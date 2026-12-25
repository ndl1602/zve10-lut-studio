/**
 * NDL Studio Pro — High-Speed 2-Pass GPU WebGL Photo & Video Engine
 * Split into 2 ultra-fast shaders so Windows Chrome/Edge (ANGLE D3D11), Mac, iOS, and Android
 * compile in <20ms with zero GPU timeouts while keeping 100% of Pro features:
 *  - Pass 1 (Spatial): Straighten, Kit 16-50mm Fix, CA Fix, Optical Portrait Bokeh,
 *                      Skin Smooth / Glow / Rosy / Face Relight / Eye Sparkle, Denoise, Sharpen & Clarity
 *  - Pass 2 (Color):   Dual 3D LUTs (10 Camera Logs + 140 Creative/.cube), Interactive RGB Curves,
 *                      Sky & Spotlight Masks, 6-Band HSL Mixer, Split Toning, Pro-Mist, Halation, Vignette & Grain
 */

window.WebGLStudio = (() => {
  const VERT_SRC = `
    attribute vec2 a_pos;
    attribute vec2 a_tex;
    varying vec2 v_tex;
    void main() {
      gl_Position = vec4(a_pos, 0.0, 1.0);
      v_tex = a_tex;
    }
  `;

  // =========================================================================
  // PASS 1: SPATIAL, LENS, PORTRAIT BEAUTY & OPTICAL BOKEH (Zero nested loops!)
  // =========================================================================
  const SPATIAL_FRAG = `
    precision highp float;
    varying vec2 v_tex;

    uniform sampler2D u_image;
    uniform vec2 u_texSize;
    uniform float u_skipSpatial;

    // Geometry & Lens (Lightroom Transform + Lens Correction)
    uniform float u_straighten;
    uniform float u_kit1650Fix;
    uniform float u_caFix;
    uniform float u_perspV;
    uniform float u_perspH;
    uniform float u_lensDistort;
    uniform float u_flipH;
    uniform float u_flipV;

    // Portrait Beauty & Bokeh
    uniform float u_bokehAmt;
    uniform float u_bokehRadius;
    uniform vec2 u_bokehCenter;
    uniform float u_bokehLight;
    uniform float u_skinSmooth;
    uniform float u_skinBright;
    uniform float u_skinRosy;
    uniform float u_faceLight;
    uniform float u_eyeSparkle;

    // Detail
    uniform float u_denoise;
    uniform float u_sharpen;
    uniform float u_clarity;

    vec2 computeUV(vec2 uv) {
      vec2 p = uv;
      if (u_flipH > 0.5) p.x = 1.0 - p.x;
      if (u_flipV > 0.5) p.y = 1.0 - p.y;
      if (u_skipSpatial < 0.5) {
        if (abs(u_perspV) > 0.001 || abs(u_perspH) > 0.001) {
          vec2 c = (p - 0.5) * 2.0;
          float fit = 1.0 - (abs(u_perspV) + abs(u_perspH)) * 0.48;
          c *= max(fit, 0.55);
          float w = 1.0 + c.y * u_perspV * 0.55 + c.x * u_perspH * 0.55;
          c /= max(w, 0.35);
          p = c * 0.5 + 0.5;
        }
        if (abs(u_straighten) > 0.0005) {
          float asp = u_texSize.x / max(u_texSize.y, 1.0);
          float c = cos(u_straighten);
          float s = sin(u_straighten);
          float zoom = max(abs(c) + abs(s) / asp, abs(c) + abs(s) * asp);
          vec2 ctr = (p - 0.5) / zoom;
          ctr.x *= asp;
          vec2 rot = vec2(ctr.x * c - ctr.y * s, ctr.x * s + ctr.y * c);
          rot.x /= asp;
          p = rot + 0.5;
        }
        float kDist = u_lensDistort + (u_kit1650Fix > 0.5 ? -0.064 : 0.0);
        if (abs(kDist) > 0.001) {
          vec2 d = (p - 0.5) * 2.0;
          float r2 = dot(d, d);
          float sc = kDist < 0.0 ? (1.0 / max(1.0 + kDist * 0.48, 0.65)) : (1.0 / (1.0 + kDist * 0.65));
          p = 0.5 + (d * (1.0 + kDist * 0.35 * r2)) * (0.5 * sc);
        }
      }
      return clamp(p, 0.0005, 0.9995);
    }

    float skinWeight(vec3 c) {
      float s = smoothstep(0.28, 0.42, c.r)
              * smoothstep(0.14, 0.26, c.g)
              * smoothstep(0.06, 0.16, c.b)
              * smoothstep(0.02, 0.10, c.r - c.g)
              * smoothstep(0.02, 0.12, c.g - c.b)
              * (1.0 - smoothstep(0.38, 0.55, c.r - c.b));
      return clamp(s, 0.0, 1.0);
    }

    void main() {
      vec2 uv = computeUV(v_tex);
      vec4 base = texture2D(u_image, uv);
      vec3 col = base.rgb;

      if (u_skipSpatial > 0.5) {
        gl_FragColor = vec4(col, base.a);
        return;
      }

      vec2 px = 1.0 / max(u_texSize, vec2(1.0));
      float asp = u_texSize.x / max(u_texSize.y, 1.0);

      // 1. Chromatic Aberration Fix (Kit 16-50mm purple/cyan fringe)
      if (u_caFix > 0.001) {
        vec2 fc = uv - 0.5;
        float sh = u_caFix * 0.0045;
        col.r = texture2D(u_image, clamp(uv - fc * sh, 0.001, 0.999)).r;
        col.b = texture2D(u_image, clamp(uv + fc * sh, 0.001, 0.999)).b;
      }

      // 2. Shared 4-neighbor sample for fast Sharpen / Denoise / Skin Smooth / Eye Sparkle
      vec3 n1 = texture2D(u_image, clamp(uv + vec2( px.x,  0.0), 0.001, 0.999)).rgb;
      vec3 n2 = texture2D(u_image, clamp(uv + vec2(-px.x,  0.0), 0.001, 0.999)).rgb;
      vec3 n3 = texture2D(u_image, clamp(uv + vec2( 0.0,  px.y), 0.001, 0.999)).rgb;
      vec3 n4 = texture2D(u_image, clamp(uv + vec2( 0.0, -px.y), 0.001, 0.999)).rgb;
      vec3 blur4 = (n1 + n2 + n3 + n4) * 0.25;

      // 3. Bilateral Denoise (edge-preserving using 4 neighbors)
      if (u_denoise > 0.001) {
        float sig = mix(0.06, 0.22, u_denoise);
        float k = 1.0 / (2.0 * sig * sig);
        float w1 = exp(-dot(n1 - col, n1 - col) * k);
        float w2 = exp(-dot(n2 - col, n2 - col) * k);
        float w3 = exp(-dot(n3 - col, n3 - col) * k);
        float w4 = exp(-dot(n4 - col, n4 - col) * k);
        vec3 dn = (col + n1*w1 + n2*w2 + n3*w3 + n4*w4) / (1.0 + w1 + w2 + w3 + w4);
        col = mix(col, dn, u_denoise * 0.92);
      }

      // 4. Portrait Beauty: Skin Smooth, Glow, Rosy, Face Relight & Eye/Hair Sparkle
      float sm = skinWeight(col);
      vec2 fd = (uv - u_bokehCenter) * vec2(asp * 1.05, 0.85);
      float faceZone = 1.0 - smoothstep(0.18, 0.56, length(fd));

      if (u_skinSmooth > 0.001 && sm > 0.02) {
        vec2 r2 = px * 2.4;
        vec3 d1 = texture2D(u_image, clamp(uv + vec2( r2.x,  r2.y), 0.001, 0.999)).rgb;
        vec3 d2 = texture2D(u_image, clamp(uv + vec2(-r2.x,  r2.y), 0.001, 0.999)).rgb;
        vec3 d3 = texture2D(u_image, clamp(uv + vec2( r2.x, -r2.y), 0.001, 0.999)).rgb;
        vec3 d4 = texture2D(u_image, clamp(uv + vec2(-r2.x, -r2.y), 0.001, 0.999)).rgb;
        float k = 1.0 / (2.0 * 0.08 * 0.08);
        float w1 = exp(-dot(d1 - col, d1 - col) * k);
        float w2 = exp(-dot(d2 - col, d2 - col) * k);
        float w3 = exp(-dot(d3 - col, d3 - col) * k);
        float w4 = exp(-dot(d4 - col, d4 - col) * k);
        vec3 soft = (col + blur4 + d1*w1 + d2*w2 + d3*w3 + d4*w4) / (2.0 + w1 + w2 + w3 + w4);
        col = mix(col, soft, sm * u_skinSmooth * 0.78);
      }

      if (u_skinBright > 0.001 && sm > 0.01) {
        float lift = u_skinBright * 0.22 * sm * (1.0 - col.r * 0.45);
        col = clamp(col + vec3(lift, lift * 0.96, lift * 0.94), 0.0, 1.0);
      }
      if (abs(u_skinRosy) > 0.001 && sm > 0.01) {
        float ra = u_skinRosy * 0.075 * sm;
        col.r = clamp(col.r + ra * 0.85, 0.0, 1.0);
        col.g = clamp(col.g - ra * 0.52, 0.0, 1.0);
        col.b = clamp(col.b + ra * 0.32, 0.0, 1.0);
      }
      if (u_faceLight > 0.001 && faceZone > 0.01) {
        float fl = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float sh = (1.0 - smoothstep(0.1, 0.78, fl)) * u_faceLight * 0.28 * faceZone;
        col = clamp(col + vec3(sh * 1.02, sh, sh * 0.98), 0.0, 1.0);
      }
      if (u_eyeSparkle > 0.001 && faceZone > 0.02) {
        float dm = (1.0 - sm * 0.85) * faceZone;
        col = clamp(col + clamp(col - blur4, -0.15, 0.15) * (u_eyeSparkle * 2.3 * dm), 0.0, 1.0);
      }

      // 5. Smart Sharpen & Clarity
      if (u_sharpen > 0.001) {
        col = clamp(col + clamp(col - blur4, -0.18, 0.18) * (u_sharpen * 2.4), 0.0, 1.0);
      }
      if (abs(u_clarity) > 0.001) {
        vec2 r3 = px * 3.2;
        vec3 wb = (
          texture2D(u_image, clamp(uv + vec2(-r3.x, -r3.y), 0.001, 0.999)).rgb +
          texture2D(u_image, clamp(uv + vec2( r3.x, -r3.y), 0.001, 0.999)).rgb +
          texture2D(u_image, clamp(uv + vec2(-r3.x,  r3.y), 0.001, 0.999)).rgb +
          texture2D(u_image, clamp(uv + vec2( r3.x,  r3.y), 0.001, 0.999)).rgb
        ) * 0.25;
        float lm = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = clamp(col + (col - wb) * (u_clarity * 0.75) * clamp(1.0 - abs(lm - 0.5) * 1.6, 0.2, 1.0), 0.0, 1.0);
      }

      // 6. Optical Portrait Bokeh (10-tap Golden-Angle Disc with specular highlight bloom)
      if (u_bokehAmt > 0.001) {
        vec2 bd = (uv - u_bokehCenter) * vec2(asp * 1.12, 0.86);
        float bm = smoothstep(u_bokehRadius * 0.62, u_bokehRadius * 1.65, length(bd));
        if (bm > 0.01) {
          float maxR = u_bokehAmt * 14.0 * bm;
          vec3 acc = vec3(0.0);
          float wSum = 0.0;
          for (int i = 0; i < 10; i++) {
            float fi = float(i);
            float rad = sqrt((fi + 0.5) / 10.0) * maxR;
            float th = fi * 2.39996323;
            vec3 s = texture2D(u_image, clamp(uv + vec2(cos(th), sin(th)) * rad * px, 0.001, 0.999)).rgb;
            float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
            float w = 1.0 + pow(max(l - 0.55, 0.0), 2.5) * (3.5 + u_bokehLight * 10.0);
            acc += s * w;
            wSum += w;
          }
          vec3 bc = (acc / max(wSum, 0.001)) * (1.0 - bm * u_bokehAmt * 0.07);
          col = mix(col, bc, bm);
        } else {
          col = clamp((col - 0.5) * (1.0 + u_bokehAmt * 0.05) + 0.5, 0.0, 1.0);
        }
      }

      // 7. Sony Kit 16-50mm OSS corner vignette compensation
      if (u_kit1650Fix > 0.5) {
        vec2 vd = (v_tex - 0.5) * vec2(1.0, u_texSize.y / max(u_texSize.x, 1.0));
        col = clamp(col * (1.0 + smoothstep(0.32, 1.12, length(vd) * 1.42) * 0.24), 0.0, 1.0);
      }

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
    }
  `;

  // =========================================================================
  // PASS 2: COLOR GRADING, DUAL 3D LUTs, CURVES, HSL, MASKS, PRO-MIST & SPLIT
  // =========================================================================
  const COLOR_FRAG = `
    precision highp float;
    varying vec2 v_tex;

    uniform sampler2D u_midTex;
    uniform sampler2D u_origTex;
    uniform sampler2D u_profileLut;
    uniform sampler2D u_creativeLut;
    uniform sampler2D u_curveLut;

    uniform vec2 u_texSize;
    uniform float u_profileSize;
    uniform float u_profileActive;
    uniform float u_creativeSize;
    uniform float u_lutIntensity;
    uniform float u_curveActive;

    // Light & Color
    uniform float u_exposure;
    uniform float u_contrast;
    uniform float u_highlights;
    uniform float u_shadows;
    uniform float u_whites;
    uniform float u_blacks;
    uniform float u_temp;
    uniform float u_tint;
    uniform float u_vibrance;
    uniform float u_saturation;
    uniform float u_dehaze;

    // HSL 6-Band Mixer
    uniform vec3 u_hsl0;
    uniform vec3 u_hsl1;
    uniform vec3 u_hsl2;
    uniform vec3 u_hsl3;
    uniform vec3 u_hsl4;
    uniform vec3 u_hsl5;
    uniform float u_hslActive;

    // Split Toning / 3-Way Color Grading, Calibration, Masks & Film
    uniform vec3 u_splitShadow;
    uniform float u_splitShadowAmt;
    uniform vec3 u_splitMid;
    uniform float u_splitMidAmt;
    uniform vec3 u_splitHigh;
    uniform float u_splitHighAmt;
    uniform float u_sonySkinFix;
    uniform float u_calRedHue;
    uniform float u_calBlueSat;
    uniform float u_ortonGlow;
    uniform float u_clippingWarn;
    uniform float u_radialExp;
    uniform vec2 u_bokehCenter;
    uniform float u_skyExp;
    uniform float u_skyTemp;
    // Lightroom Pro Multi-Region Masks (3 interactive Radial/Linear masks with Invert)
    uniform float u_maskActive;
    uniform vec4 u_m0Geo;
    uniform vec4 u_m0Meta;
    uniform vec4 u_m0Adj;
    uniform vec4 u_m1Geo;
    uniform vec4 u_m1Meta;
    uniform vec4 u_m1Adj;
    uniform vec4 u_m2Geo;
    uniform vec4 u_m2Meta;
    uniform vec4 u_m2Adj;

    uniform float u_mist;
    uniform float u_halation;
    uniform float u_fade;
    uniform float u_vignette;
    uniform float u_grain;
    uniform float u_time;

    // Viewport
    uniform float u_splitPos;
    uniform float u_splitEnabled;
    uniform float u_showOriginal;
    uniform float u_skipSpatial;
    uniform float u_useOrigSrc;

    vec3 sample3DLUT(sampler2D lutTex, vec3 color, float size) {
      vec3 c = clamp(color, 0.0, 1.0);
      float maxIdx = size - 1.0;
      float bS = c.b * maxIdx;
      float b0 = floor(bS);
      float b1 = min(b0 + 1.0, maxIdx);
      float texW = size * size;
      float u0 = (b0 * size + c.r * maxIdx + 0.5) / texW;
      float u1 = (b1 * size + c.r * maxIdx + 0.5) / texW;
      float v  = (c.g * maxIdx + 0.5) / size;
      return mix(texture2D(lutTex, vec2(u0, v)).rgb, texture2D(lutTex, vec2(u1, v)).rgb, bS - b0);
    }

    float rand(vec2 co) {
      return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
    }

    vec3 rgb2hsl(vec3 c) {
      float mx = max(c.r, max(c.g, c.b));
      float mn = min(c.r, min(c.g, c.b));
      float l = (mx + mn) * 0.5;
      float s = 0.0, h = 0.0;
      if (mx != mn) {
        float d = mx - mn;
        s = l > 0.5 ? d / (2.0 - mx - mn) : d / (mx + mn);
        if (mx == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
        else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
        else h = (c.r - c.g) / d + 4.0;
        h /= 6.0;
      }
      return vec3(h, s, l);
    }

    float h2r(float p, float q, float t) {
      if (t < 0.0) t += 1.0;
      if (t > 1.0) t -= 1.0;
      if (t < 1.0/6.0) return p + (q - p) * 6.0 * t;
      if (t < 0.5) return q;
      if (t < 2.0/3.0) return p + (q - p) * (2.0/3.0 - t) * 6.0;
      return p;
    }

    vec3 hsl2rgb(vec3 hsl) {
      float h = fract(hsl.x), s = clamp(hsl.y, 0.0, 1.0), l = clamp(hsl.z, 0.0, 1.0);
      if (s < 0.0001) return vec3(l);
      float q = l < 0.5 ? l * (1.0 + s) : l + s - l * s;
      float p = 2.0 * l - q;
      return vec3(h2r(p, q, h + 1.0/3.0), h2r(p, q, h), h2r(p, q, h - 1.0/3.0));
    }

    float bw(float deg, float c, float w) {
      float d = abs(deg - c);
      if (d > 180.0) d = 360.0 - d;
      return d >= w ? 0.0 : cos((d / w) * 1.5707963);
    }

    vec3 applyHSL(vec3 rgb) {
      vec3 hsl = rgb2hsl(rgb);
      if (hsl.y < 0.02) return rgb;
      float deg = hsl.x * 360.0;
      float w0 = bw(deg, 0.0, 32.0),  w1 = bw(deg, 30.0, 32.0),  w2 = bw(deg, 60.0, 34.0);
      float w3 = bw(deg, 120.0, 52.0), w4 = bw(deg, 185.0, 42.0), w5 = bw(deg, 225.0, 48.0);
      float dh = w0*u_hsl0.x + w1*u_hsl1.x + w2*u_hsl2.x + w3*u_hsl3.x + w4*u_hsl4.x + w5*u_hsl5.x;
      float ds = w0*u_hsl0.y + w1*u_hsl1.y + w2*u_hsl2.y + w3*u_hsl3.y + w4*u_hsl4.y + w5*u_hsl5.y;
      float dl = w0*u_hsl0.z + w1*u_hsl1.z + w2*u_hsl2.z + w3*u_hsl3.z + w4*u_hsl4.z + w5*u_hsl5.z;
      hsl.x = fract(hsl.x + dh * 0.09);
      hsl.y = clamp(hsl.y * (1.0 + ds * 0.85), 0.0, 1.0);
      hsl.z = clamp(hsl.z + dl * 0.22 * hsl.y, 0.0, 1.0);
      return hsl2rgb(hsl);
    }

    void main() {
      // Note: FBO texture is not Y-flipped, while u_origTex has Y=0 at top
      vec2 fboUV = vec2(v_tex.x, 1.0 - v_tex.y);
      if (u_showOriginal > 0.5 || (u_splitEnabled > 0.5 && v_tex.x < u_splitPos)) {
        gl_FragColor = texture2D(u_origTex, v_tex);
        return;
      }

      vec4 mid = u_useOrigSrc > 0.5 ? texture2D(u_origTex, v_tex) : texture2D(u_midTex, fboUV);
      vec3 color = mid.rgb;

      // 1. Camera Input Log Profile LUT & Sony ZV-E10 Skin Calibration
      if (u_profileActive > 0.5) {
        color = sample3DLUT(u_profileLut, color, u_profileSize);
      }
      if (u_sonySkinFix > 0.5) {
        float skM = smoothstep(0.03, 0.16, color.r - color.b) * smoothstep(0.18, 0.45, color.r) * (1.0 - smoothstep(0.85, 1.0, color.r));
        color.r += 0.022 * skM;
        color.g -= 0.014 * skM + 0.008 * (1.0 - color.r);
        color.b += 0.008 * skM;
        color = clamp(color, 0.0, 1.0);
      }
      if (abs(u_calRedHue) > 0.001 || abs(u_calBlueSat) > 0.001) {
        // Lightroom Pro Camera Calibration (Red Primary Hue + Blue Primary Teal/Orange boost)
        if (abs(u_calRedHue) > 0.001) {
          float rW = max(0.0, color.r - max(color.g, color.b) * 0.72);
          color.g = clamp(color.g + u_calRedHue * 0.18 * rW, 0.0, 1.0);
          color.b = clamp(color.b - u_calRedHue * 0.08 * rW, 0.0, 1.0);
        }
        if (abs(u_calBlueSat) > 0.001) {
          float bL = dot(color, vec3(0.2126, 0.7152, 0.0722));
          float bSat = u_calBlueSat * 0.35;
          color.r = clamp(color.r + bSat * 0.22 * (color.r - bL), 0.0, 1.0);
          color.g = clamp(color.g + bSat * 0.14 * (color.b - color.r), 0.0, 1.0);
          color.b = clamp(color.b + bSat * 0.38 * (color.b - bL), 0.0, 1.0);
        }
      }

      // 2. Dehaze
      if (abs(u_dehaze) > 0.001) {
        float d = u_dehaze * 0.35;
        if (d > 0.0) {
          color = clamp((color - d * 0.42) / max(1.0 - d * 0.42, 0.25), 0.0, 1.0);
          float dl = dot(color, vec3(0.2126, 0.7152, 0.0722));
          color = clamp(mix(vec3(dl), color, 1.0 + d * 0.45), 0.0, 1.0);
        } else {
          color = mix(color, vec3(0.75), (-d) * 0.35);
        }
      }

      // 3. Exposure, Temp & Tint
      color *= pow(2.0, u_exposure);
      color.r += u_temp * 0.14 - u_tint * 0.04;
      color.g += u_tint * 0.11;
      color.b -= u_temp * 0.14 + u_tint * 0.04;
      color = clamp(color, 0.0, 1.0);

      // 4. Light Zones & Contrast
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color += u_highlights * 0.26 * smoothstep(0.45, 1.0, luma);
      color += u_shadows    * 0.26 * (1.0 - smoothstep(0.0, 0.55, luma));
      color += u_whites     * 0.22 * smoothstep(0.70, 1.0, luma);
      color += u_blacks     * 0.22 * (1.0 - smoothstep(0.0, 0.30, luma));
      color = clamp(color, 0.0, 1.0);
      if (abs(u_contrast) > 0.001) {
        color = clamp((color - 0.5) * (1.0 + u_contrast * 0.85) + 0.5, 0.0, 1.0);
      }

      // 5. Creative 3D LUT (140 Built-in or Custom .cube)
      if (u_lutIntensity > 0.001) {
        color = mix(color, sample3DLUT(u_creativeLut, color, u_creativeSize), u_lutIntensity);
      }

      // 6. Interactive RGB / R / G / B 1D Tone Curve LUT
      if (u_curveActive > 0.5) {
        color.r = texture2D(u_curveLut, vec2((color.r * 255.0 + 0.5) / 256.0, 0.5)).r;
        color.g = texture2D(u_curveLut, vec2((color.g * 255.0 + 0.5) / 256.0, 0.5)).g;
        color.b = texture2D(u_curveLut, vec2((color.b * 255.0 + 0.5) / 256.0, 0.5)).b;
      }

      // 7. Local Masks (Sky Gradient & Subject Spotlight)
      if (u_skipSpatial < 0.5) {
        if (abs(u_skyExp) > 0.001 || abs(u_skyTemp) > 0.001) {
          float sm = 1.0 - smoothstep(0.05, 0.58, v_tex.y);
          if (abs(u_skyExp) > 0.001) color *= pow(2.0, u_skyExp * sm);
          if (abs(u_skyTemp) > 0.001) { color.r += u_skyTemp * 0.14 * sm; color.b -= u_skyTemp * 0.14 * sm; }
          color = clamp(color, 0.0, 1.0);
        }
        if (abs(u_radialExp) > 0.001) {
          float asp = u_texSize.x / max(u_texSize.y, 1.0);
          float spot = 1.0 - smoothstep(0.18, 0.72, length((v_tex - u_bokehCenter) * vec2(asp, 1.0)));
          color = clamp(color * pow(2.0, u_radialExp * 0.65 * spot - u_radialExp * 0.25 * (1.0 - spot)), 0.0, 1.0);
        }
        if (u_maskActive > 0.5) {
          float aspM = u_texSize.x / max(u_texSize.y, 1.0);
          for (int mi = 0; mi < 3; mi++) {
            vec4 geo = mi == 0 ? u_m0Geo : (mi == 1 ? u_m1Geo : u_m2Geo);
            vec4 meta = mi == 0 ? u_m0Meta : (mi == 1 ? u_m1Meta : u_m2Meta);
            vec4 adj = mi == 0 ? u_m0Adj : (mi == 1 ? u_m1Adj : u_m2Adj);
            if (meta.w > 0.5) {
              float wMask = 0.0;
              float feather = clamp(meta.y, 0.05, 1.0);
              if (meta.x < 0.5) {
                // Radial ellipse mask: geo = (cx, cy, rx, ry)
                vec2 dv = (v_tex - geo.xy) / max(geo.zw, vec2(0.03));
                dv.x *= aspM / max(aspM, 1.0);
                float dist = length(dv);
                wMask = 1.0 - smoothstep(max(0.0, 1.0 - feather), 1.0 + feather * 0.35, dist);
              } else {
                // Linear gradient mask: geo = (x0, y0, x1, y1)
                vec2 a = geo.xy;
                vec2 ab = geo.zw - geo.xy;
                float len2 = max(dot(ab, ab), 0.0004);
                float t = clamp(dot(v_tex - a, ab) / len2, 0.0, 1.0);
                wMask = 1.0 - smoothstep(0.0, max(feather, 0.12), t);
              }
              if (meta.z > 0.5) wMask = 1.0 - wMask;
              if (wMask > 0.001) {
                if (abs(adj.x) > 0.001) color *= pow(2.0, adj.x * wMask);
                if (abs(adj.y) > 0.001) color = (color - 0.5) * (1.0 + adj.y * 0.75 * wMask) + 0.5;
                if (abs(adj.z) > 0.001) { color.r += adj.z * 0.14 * wMask; color.b -= adj.z * 0.14 * wMask; }
                if (abs(adj.w) > 0.001) {
                  float ml = dot(color, vec3(0.2126, 0.7152, 0.0722));
                  color = mix(vec3(ml), color, 1.0 + adj.w * wMask);
                }
                color = clamp(color, 0.0, 1.0);
              }
            }
          }
        }
      }

      // 8. 6-Band HSL Color Mixer & Lightroom 3-Way Color Grading
      if (u_hslActive > 0.5) color = applyHSL(color);
      if (u_splitShadowAmt > 0.001 || u_splitMidAmt > 0.001 || u_splitHighAmt > 0.001) {
        float ls = dot(color, vec3(0.2126, 0.7152, 0.0722));
        if (u_splitShadowAmt > 0.001) color = mix(color, clamp(color + (u_splitShadow - 0.5) * 0.45, 0.0, 1.0), pow(1.0 - ls, 2.0) * u_splitShadowAmt);
        if (u_splitMidAmt > 0.001)    color = mix(color, clamp(color + (u_splitMid    - 0.5) * 0.40, 0.0, 1.0), 4.0 * ls * (1.0 - ls) * u_splitMidAmt);
        if (u_splitHighAmt > 0.001)   color = mix(color, clamp(color + (u_splitHigh   - 0.5) * 0.45, 0.0, 1.0), pow(ls, 2.0) * u_splitHighAmt);
      }

      // 9. Vibrance, Saturation & Matte Fade
      float l2 = dot(color, vec3(0.2126, 0.7152, 0.0722));
      float curSat = max(color.r, max(color.g, color.b)) - min(color.r, min(color.g, color.b));
      if (abs(u_vibrance) > 0.001) color = mix(vec3(l2), color, 1.0 + (1.0 - curSat) * u_vibrance * 0.85);
      if (abs(u_saturation) > 0.001) color = mix(vec3(l2), color, 1.0 + u_saturation);
      color = clamp(color, 0.0, 1.0);
      if (u_fade > 0.001) {
        float f = u_fade * 0.14;
        color = f + color * (1.0 - f * 1.1);
      }

      // 10. Black Pro-Mist, Orton Dream Glow, Film Halation, Vignette & Grain (zero loops!)
      if (u_skipSpatial < 0.5) {
        if (u_mist > 0.001 || u_halation > 0.001 || u_ortonGlow > 0.001) {
          vec2 px = (1.0 / max(u_texSize, vec2(1.0))) * (u_ortonGlow > 0.001 ? 10.5 : 7.5);
          vec3 b1, b2, b3, b4;
          if (u_useOrigSrc > 0.5) {
            b1 = texture2D(u_origTex, clamp(v_tex + vec2( px.x,  px.y), 0.001, 0.999)).rgb;
            b2 = texture2D(u_origTex, clamp(v_tex + vec2(-px.x,  px.y), 0.001, 0.999)).rgb;
            b3 = texture2D(u_origTex, clamp(v_tex + vec2( px.x, -px.y), 0.001, 0.999)).rgb;
            b4 = texture2D(u_origTex, clamp(v_tex + vec2(-px.x, -px.y), 0.001, 0.999)).rgb;
          } else {
            b1 = texture2D(u_midTex, clamp(fboUV + vec2( px.x,  px.y), 0.001, 0.999)).rgb;
            b2 = texture2D(u_midTex, clamp(fboUV + vec2(-px.x,  px.y), 0.001, 0.999)).rgb;
            b3 = texture2D(u_midTex, clamp(fboUV + vec2( px.x, -px.y), 0.001, 0.999)).rgb;
            b4 = texture2D(u_midTex, clamp(fboUV + vec2(-px.x, -px.y), 0.001, 0.999)).rgb;
          }
          vec3 avgB = (b1 + b2 + b3 + b4) * 0.25;
          float bMask = smoothstep(0.58, 1.0, dot(avgB, vec3(0.2126, 0.7152, 0.0722)));
          vec3 bloom = avgB * bMask;
          if (u_mist > 0.001) {
            color = clamp(color + bloom * (u_mist * 0.55), 0.0, 1.0);
            color = mix(color, color + vec3(0.025), u_mist * 0.25 * (1.0 - l2));
          }
          if (u_ortonGlow > 0.001) {
            vec3 softScreen = 1.0 - (1.0 - color) * (1.0 - avgB * 0.88);
            color = mix(color, clamp(softScreen * 0.96, 0.0, 1.0), u_ortonGlow * 0.48);
          }
          if (u_halation > 0.001) {
            color = clamp(color + vec3(1.0, 0.34, 0.10) * dot(bloom, vec3(0.3, 0.5, 0.2)) * (u_halation * 0.85), 0.0, 1.0);
          }
        }
        if (abs(u_vignette) > 0.001) {
          vec2 d = (v_tex - 0.5) * vec2(1.0, u_texSize.y / max(u_texSize.x, 1.0));
          float vig = smoothstep(0.35, 1.15, length(d) * 1.45);
          color = u_vignette > 0.0 ? color * (1.0 - vig * u_vignette * 0.75) : mix(color, vec3(1.0), vig * (-u_vignette) * 0.45);
        }
        if (u_grain > 0.001) {
          float n = (rand(v_tex * u_texSize * 0.5 + vec2(u_time, u_time * 1.37)) - 0.5) * (u_grain * 0.16);
          color += n * clamp(1.0 - abs(l2 - 0.5) * 1.4, 0.35, 1.0);
        }
      }

      color = clamp(color, 0.0, 1.0);
      // 11. Lightroom Highlight / Shadow Clipping Alert (J key)
      if (u_clippingWarn > 0.5) {
        if (color.r >= 0.992 || color.g >= 0.992 || color.b >= 0.992) color = vec3(1.0, 0.14, 0.18);
        else if (color.r <= 0.008 && color.g <= 0.008 && color.b <= 0.008) color = vec3(0.14, 0.46, 1.0);
      }

      gl_FragColor = vec4(color, mid.a);
    }
  `;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error("WebGL Shader error: " + log);
    }
    return sh;
  }

  function buildProgram(gl, fragSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error("WebGL Program error: " + gl.getProgramInfoLog(prog));
    }
    return prog;
  }

  function createTexture(gl) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return tex;
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext("webgl", {
        preserveDrawingBuffer: true,
        antialias: false,
        alpha: false,
        powerPreference: "high-performance",
      });
      if (!gl) throw new Error("Trình duyệt không hỗ trợ WebGL.");
      this.gl = gl;

      this.spatialProg = buildProgram(gl, SPATIAL_FRAG);
      this.colorProg = buildProgram(gl, COLOR_FRAG);

      // Shared fullscreen quad buffers
      this.posBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);

      this.texBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.texBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0]), gl.STATIC_DRAW);

      // Textures & Intermediate Framebuffer (Pass 1 -> Pass 2)
      this.imageTex = createTexture(gl);
      this.midTex = createTexture(gl);
      this.profileTex = createTexture(gl);
      this.creativeTex = createTexture(gl);
      this.compareTex = createTexture(gl);
      this.curveTex = createTexture(gl);
      this.fbo = gl.createFramebuffer();

      this.profileSize = 17;
      this.creativeSize = 17;
      this.compareSize = 17;
      this.imgWidth = 1;
      this.imgHeight = 1;
      this.hasImage = false;
      this.curveActive = false;

      // Uniform lookup tables
      this.us = {};
      for (const n of [
        "u_image", "u_texSize", "u_skipSpatial", "u_straighten", "u_kit1650Fix", "u_caFix",
        "u_perspV", "u_perspH", "u_lensDistort", "u_flipH", "u_flipV",
        "u_bokehAmt", "u_bokehRadius", "u_bokehCenter", "u_bokehLight",
        "u_skinSmooth", "u_skinBright", "u_skinRosy", "u_faceLight", "u_eyeSparkle",
        "u_denoise", "u_sharpen", "u_clarity",
      ]) {
        this.us[n] = gl.getUniformLocation(this.spatialProg, n);
      }

      this.uc = {};
      for (const n of [
        "u_midTex", "u_origTex", "u_profileLut", "u_creativeLut", "u_curveLut",
        "u_texSize", "u_profileSize", "u_profileActive", "u_creativeSize", "u_lutIntensity", "u_curveActive",
        "u_exposure", "u_contrast", "u_highlights", "u_shadows", "u_whites", "u_blacks",
        "u_temp", "u_tint", "u_vibrance", "u_saturation", "u_dehaze",
        "u_hsl0", "u_hsl1", "u_hsl2", "u_hsl3", "u_hsl4", "u_hsl5", "u_hslActive",
        "u_splitShadow", "u_splitShadowAmt", "u_splitMid", "u_splitMidAmt", "u_splitHigh", "u_splitHighAmt",
        "u_sonySkinFix", "u_calRedHue", "u_calBlueSat", "u_ortonGlow", "u_clippingWarn",
        "u_radialExp", "u_bokehCenter", "u_skyExp", "u_skyTemp",
        "u_maskActive",
        "u_m0Geo", "u_m0Meta", "u_m0Adj",
        "u_m1Geo", "u_m1Meta", "u_m1Adj",
        "u_m2Geo", "u_m2Meta", "u_m2Adj",
        "u_mist", "u_halation", "u_fade", "u_vignette", "u_grain", "u_time",
        "u_splitPos", "u_splitEnabled", "u_showOriginal", "u_skipSpatial", "u_useOrigSrc",
      ]) {
        this.uc[n] = gl.getUniformLocation(this.colorProg, n);
      }

      // Bind static sampler units
      gl.useProgram(this.spatialProg);
      gl.uniform1i(this.us.u_image, 0);

      gl.useProgram(this.colorProg);
      gl.uniform1i(this.uc.u_origTex, 0);
      gl.uniform1i(this.uc.u_profileLut, 1);
      gl.uniform1i(this.uc.u_creativeLut, 2);
      gl.uniform1i(this.uc.u_curveLut, 3);
      gl.uniform1i(this.uc.u_midTex, 4);

      this._resizeFBO(1, 1);
      this.setProfileLUT(window.LUTEngine.IDENTITY_LUT);
      this.setCreativeLUT(window.LUTEngine.IDENTITY_LUT);

      const idCurve = new Uint8Array(256 * 4);
      for (let i = 0; i < 256; i++) {
        idCurve[i * 4] = i; idCurve[i * 4 + 1] = i; idCurve[i * 4 + 2] = i; idCurve[i * 4 + 3] = 255;
      }
      this.setCurveLUT(idCurve, false);
    }

    _bindQuad(prog) {
      const gl = this.gl;
      const aPos = gl.getAttribLocation(prog, "a_pos");
      gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      const aTex = gl.getAttribLocation(prog, "a_tex");
      gl.bindBuffer(gl.ARRAY_BUFFER, this.texBuf);
      gl.enableVertexAttribArray(aTex);
      gl.vertexAttribPointer(aTex, 2, gl.FLOAT, false, 0, 0);
    }

    _resizeFBO(w, h) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.midTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.midTex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    setImage(source, maxDim = 0) {
      const gl = this.gl;
      const hwMax = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096, 8192);
      const limit = maxDim > 0 ? Math.min(maxDim, hwMax) : hwMax;
      let w = source.naturalWidth || source.videoWidth || source.width;
      let h = source.naturalHeight || source.videoHeight || source.height;
      if (!w || !h) return;
      let uploadSrc = source;

      if (w > limit || h > limit) {
        const scale = limit / Math.max(w, h);
        w = Math.round(w * scale);
        h = Math.round(h * scale);
        const tmp = document.createElement("canvas");
        tmp.width = w; tmp.height = h;
        const ctx = tmp.getContext("2d");
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(source, 0, 0, w, h);
        uploadSrc = tmp;
      }

      if (this.imgWidth !== w || this.imgHeight !== h) {
        this.imgWidth = w;
        this.imgHeight = h;
        this.canvas.width = w;
        this.canvas.height = h;
        this._resizeFBO(w, h);
      }

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, uploadSrc);
      this.hasImage = true;
    }

    updateVideoFrame(videoEl) {
      if (!videoEl || videoEl.readyState < 2) return false;
      const w = videoEl.videoWidth, h = videoEl.videoHeight;
      if (!w || !h) return false;
      const gl = this.gl;
      if (this.imgWidth !== w || this.imgHeight !== h) {
        this.imgWidth = w; this.imgHeight = h;
        this.canvas.width = w; this.canvas.height = h;
        this._resizeFBO(w, h);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, videoEl);
      this.hasImage = true;
      return true;
    }

    setProfileLUT(lut) {
      const gl = this.gl;
      this.profileSize = lut.size;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.profileTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, lut.size * lut.size, lut.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut.data);
    }

    setCreativeLUT(lut) {
      const gl = this.gl;
      this.creativeSize = lut.size;
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.creativeTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, lut.size * lut.size, lut.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut.data);
    }

    setCompareLUT(lut) {
      const gl = this.gl;
      this.compareSize = lut.size;
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.compareTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, lut.size * lut.size, lut.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut.data);
      gl.bindTexture(gl.TEXTURE_2D, this.creativeTex);
    }

    setCurveLUT(rgba256, active) {
      const gl = this.gl;
      this.curveActive = !!active;
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.curveTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba256);
    }

    render(state, opts = {}) {
      if (!this.hasImage) return;
      const gl = this.gl;
      const hasSpatialWork =
        Math.abs(state.straighten || 0) > 0.01 ||
        Math.abs(state.perspV || 0) > 0.01 ||
        Math.abs(state.perspH || 0) > 0.01 ||
        Math.abs(state.lensDistort || 0) > 0.01 ||
        !!state.flipH ||
        !!state.flipV ||
        !!state.kit1650Fix ||
        (state.caFix || 0) > 0 ||
        (state.bokehAmt || 0) > 0 ||
        (state.skinSmooth || 0) > 0 ||
        (state.skinBright || 0) > 0 ||
        (state.skinRosy || 0) > 0 ||
        (state.faceLight || 0) > 0 ||
        (state.eyeSparkle || 0) > 0 ||
        (state.denoise || 0) > 0 ||
        (state.sharpen || 0) > 0 ||
        Math.abs(state.clarity || 0) > 0;
      const skipPass1 = opts.skipSpatial || !hasSpatialWork ? 1.0 : 0.0;
      const skip = opts.skipSpatial ? 1.0 : 0.0;

      // === PASS 1: Spatial -> FBO (SKIPPED COMPLETELY when no spatial work -> 2x GPU Speed!) ===
      if (skipPass1 < 0.5) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
        gl.viewport(0, 0, this.imgWidth, this.imgHeight);
        gl.useProgram(this.spatialProg);
        this._bindQuad(this.spatialProg);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.imageTex);

        gl.uniform2f(this.us.u_texSize, this.imgWidth, this.imgHeight);
        gl.uniform1f(this.us.u_skipSpatial, 0.0);
        gl.uniform1f(this.us.u_straighten, ((state.straighten || 0) * Math.PI) / 180.0);
        gl.uniform1f(this.us.u_kit1650Fix, state.kit1650Fix ? 1.0 : 0.0);
        gl.uniform1f(this.us.u_caFix, (state.caFix || 0) / 100.0);
        gl.uniform1f(this.us.u_perspV, (state.perspV || 0) / 100.0);
        gl.uniform1f(this.us.u_perspH, (state.perspH || 0) / 100.0);
        gl.uniform1f(this.us.u_lensDistort, (state.lensDistort || 0) / 100.0);
        gl.uniform1f(this.us.u_flipH, state.flipH ? 1.0 : 0.0);
        gl.uniform1f(this.us.u_flipV, state.flipV ? 1.0 : 0.0);

        gl.uniform1f(this.us.u_bokehAmt, (state.bokehAmt || 0) / 100.0);
        gl.uniform1f(this.us.u_bokehRadius, (state.bokehRadius ?? 36) / 100.0);
        gl.uniform2f(this.us.u_bokehCenter, state.bokehX ?? 0.5, state.bokehY ?? 0.42);
        gl.uniform1f(this.us.u_bokehLight, (state.bokehLight || 35) / 100.0);

        gl.uniform1f(this.us.u_skinSmooth, (state.skinSmooth || 0) / 100.0);
        gl.uniform1f(this.us.u_skinBright, (state.skinBright || 0) / 100.0);
        gl.uniform1f(this.us.u_skinRosy, (state.skinRosy || 0) / 100.0);
        gl.uniform1f(this.us.u_faceLight, (state.faceLight || 0) / 100.0);
        gl.uniform1f(this.us.u_eyeSparkle, (state.eyeSparkle || 0) / 100.0);

        gl.uniform1f(this.us.u_denoise, (state.denoise || 0) / 100.0);
        gl.uniform1f(this.us.u_sharpen, (state.sharpen || 0) / 100.0);
        gl.uniform1f(this.us.u_clarity, (state.clarity || 0) / 100.0);

        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      // === PASS 2: Color Grading -> Screen Canvas ===
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.useProgram(this.colorProg);
      this._bindQuad(this.colorProg);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
      if (skipPass1 < 0.5) {
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D, this.midTex);
      }
      gl.uniform1f(this.uc.u_useOrigSrc, skipPass1);

      gl.uniform2f(this.uc.u_texSize, this.imgWidth, this.imgHeight);
      gl.uniform1f(this.uc.u_profileSize, this.profileSize);
      gl.uniform1f(this.uc.u_profileActive, state.profile && state.profile !== "none" ? 1.0 : 0.0);
      gl.uniform1f(this.uc.u_creativeSize, this.creativeSize);
      gl.uniform1f(this.uc.u_lutIntensity, state.lut && state.lut !== "none" ? (state.lutIntensity ?? 100) / 100.0 : 0.0);
      gl.uniform1f(this.uc.u_curveActive, this.curveActive ? 1.0 : 0.0);

      gl.uniform1f(this.uc.u_exposure, state.exposure || 0);
      gl.uniform1f(this.uc.u_contrast, (state.contrast || 0) / 100.0);
      gl.uniform1f(this.uc.u_highlights, (state.highlights || 0) / 100.0);
      gl.uniform1f(this.uc.u_shadows, (state.shadows || 0) / 100.0);
      gl.uniform1f(this.uc.u_whites, (state.whites || 0) / 100.0);
      gl.uniform1f(this.uc.u_blacks, (state.blacks || 0) / 100.0);
      gl.uniform1f(this.uc.u_temp, (state.temp || 0) / 100.0);
      gl.uniform1f(this.uc.u_tint, (state.tint || 0) / 100.0);
      gl.uniform1f(this.uc.u_vibrance, (state.vibrance || 0) / 100.0);
      gl.uniform1f(this.uc.u_saturation, (state.saturation || 0) / 100.0);
      gl.uniform1f(this.uc.u_dehaze, (state.dehaze || 0) / 100.0);

      const hsl = state.hsl || {};
      const bands = ["red", "orange", "yellow", "green", "aqua", "blue"];
      let hslActive = 0.0;
      bands.forEach((b, idx) => {
        const v = hsl[b] || { h: 0, s: 0, l: 0 };
        if (v.h || v.s || v.l) hslActive = 1.0;
        gl.uniform3f(this.uc["u_hsl" + idx], (v.h || 0) / 100.0, (v.s || 0) / 100.0, (v.l || 0) / 100.0);
      });
      gl.uniform1f(this.uc.u_hslActive, hslActive);

      const hueToRgb = (deg) => {
        const h = ((((deg || 0) % 360) + 360) % 360) / 60;
        const x = 1 - Math.abs((h % 2) - 1);
        if (h < 1) return [1, x, 0];
        if (h < 2) return [x, 1, 0];
        if (h < 3) return [0, 1, x];
        if (h < 4) return [0, x, 1];
        if (h < 5) return [x, 0, 1];
        return [1, 0, x];
      };
      const shRgb = hueToRgb(state.splitShadowHue || 210);
      const midRgb = hueToRgb(state.splitMidHue || 32);
      const hiRgb = hueToRgb(state.splitHighHue || 38);
      gl.uniform3f(this.uc.u_splitShadow, shRgb[0], shRgb[1], shRgb[2]);
      gl.uniform1f(this.uc.u_splitShadowAmt, (state.splitShadowAmt || 0) / 100.0);
      gl.uniform3f(this.uc.u_splitMid, midRgb[0], midRgb[1], midRgb[2]);
      gl.uniform1f(this.uc.u_splitMidAmt, (state.splitMidAmt || 0) / 100.0);
      gl.uniform3f(this.uc.u_splitHigh, hiRgb[0], hiRgb[1], hiRgb[2]);
      gl.uniform1f(this.uc.u_splitHighAmt, (state.splitHighAmt || 0) / 100.0);

      gl.uniform1f(this.uc.u_sonySkinFix, state.sonySkinFix ? 1.0 : 0.0);
      gl.uniform1f(this.uc.u_calRedHue, (state.calRedHue || 0) / 100.0);
      gl.uniform1f(this.uc.u_calBlueSat, (state.calBlueSat || 0) / 100.0);
      gl.uniform1f(this.uc.u_ortonGlow, (state.ortonGlow || 0) / 100.0);
      gl.uniform1f(this.uc.u_clippingWarn, opts.clippingWarn ? 1.0 : 0.0);

      gl.uniform1f(this.uc.u_radialExp, (state.radialExp || 0) / 100.0);
      gl.uniform2f(this.uc.u_bokehCenter, state.bokehX ?? 0.5, state.bokehY ?? 0.42);
      gl.uniform1f(this.uc.u_skyExp, (state.skyExp || 0) / 100.0);
      gl.uniform1f(this.uc.u_skyTemp, (state.skyTemp || 0) / 100.0);

      const masks = Array.isArray(state.masks) ? state.masks : [];
      let anyMask = 0.0;
      for (let mi = 0; mi < 3; mi++) {
        const m = masks[mi];
        const enabled = !!(m && m.enabled !== false && (Math.abs(m.exposure || 0) > 0.005 || Math.abs(m.contrast || 0) > 0.5 || Math.abs(m.temp || 0) > 0.5 || Math.abs(m.sat || 0) > 0.5));
        if (enabled) anyMask = 1.0;
        gl.uniform4f(this.uc[`u_m${mi}Geo`], m?.x ?? 0.5, m?.y ?? 0.45, m?.rx ?? 0.28, m?.ry ?? 0.28);
        gl.uniform4f(this.uc[`u_m${mi}Meta`], m?.type === "linear" ? 1.0 : 0.0, (m?.feather ?? 55) / 100.0, m?.invert ? 1.0 : 0.0, enabled ? 1.0 : 0.0);
        gl.uniform4f(this.uc[`u_m${mi}Adj`], Number(m?.exposure || 0), (m?.contrast || 0) / 100.0, (m?.temp || 0) / 100.0, (m?.sat || 0) / 100.0);
      }
      gl.uniform1f(this.uc.u_maskActive, anyMask);

      gl.uniform1f(this.uc.u_mist, (state.mist || 0) / 100.0);
      gl.uniform1f(this.uc.u_halation, (state.halation || 0) / 100.0);
      gl.uniform1f(this.uc.u_fade, (state.fade || 0) / 100.0);
      gl.uniform1f(this.uc.u_vignette, (state.vignette || 0) / 100.0);
      gl.uniform1f(this.uc.u_grain, (state.grain || 0) / 100.0);
      gl.uniform1f(this.uc.u_time, opts.time || 0.0);

      gl.uniform1f(this.uc.u_splitPos, opts.splitPos ?? 0.5);
      gl.uniform1f(this.uc.u_splitEnabled, opts.splitEnabled && !opts.dualCompare ? 1.0 : 0.0);
      gl.uniform1f(this.uc.u_showOriginal, opts.showOriginal ? 1.0 : 0.0);
      gl.uniform1f(this.uc.u_skipSpatial, skip);

      if (opts.dualCompare && !opts.showOriginal) {
        const splitX = Math.max(0, Math.min(this.canvas.width, Math.round((opts.splitPos ?? 0.5) * this.canvas.width)));
        gl.enable(gl.SCISSOR_TEST);
        // Left half: Compare LUT B
        gl.scissor(0, 0, splitX, this.canvas.height);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, this.compareTex);
        gl.uniform1f(this.uc.u_creativeSize, this.compareSize);
        gl.uniform1f(this.uc.u_lutIntensity, opts.compareLutActive ? (state.lutIntensity ?? 100) / 100.0 : 0.0);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        // Right half: Active LUT A
        gl.scissor(splitX, 0, this.canvas.width - splitX, this.canvas.height);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, this.creativeTex);
        gl.uniform1f(this.uc.u_creativeSize, this.creativeSize);
        gl.uniform1f(this.uc.u_lutIntensity, state.lut && state.lut !== "none" ? (state.lutIntensity ?? 100) / 100.0 : 0.0);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        gl.disable(gl.SCISSOR_TEST);
      } else {
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, this.creativeTex);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
    }

    exportCanvas(aspectRatio = "original", rotation = 0, upscale2x = false) {
      const src = this.canvas;
      const rad = ((rotation % 360) * Math.PI) / 180;
      const swap = Math.abs(rotation % 180) === 90;
      const rotW = swap ? src.height : src.width;
      const rotH = swap ? src.width : src.height;

      const rotCanvas = document.createElement("canvas");
      rotCanvas.width = rotW;
      rotCanvas.height = rotH;
      const rctx = rotCanvas.getContext("2d");
      rctx.translate(rotW / 2, rotH / 2);
      rctx.rotate(rad);
      rctx.drawImage(src, -src.width / 2, -src.height / 2);

      let out = rotCanvas;
      if (aspectRatio && aspectRatio !== "original") {
        const ratios = { "1:1": 1, "4:5": 4 / 5, "3:2": 3 / 2, "16:9": 16 / 9, "9:16": 9 / 16 };
        const targetR = ratios[aspectRatio];
        if (targetR) {
          const curR = rotW / rotH;
          let cw = rotW, ch = rotH, cx = 0, cy = 0;
          if (curR > targetR) { cw = Math.round(rotH * targetR); cx = Math.round((rotW - cw) / 2); }
          else { ch = Math.round(rotW / targetR); cy = Math.round((rotH - ch) / 2); }
          out = document.createElement("canvas");
          out.width = cw; out.height = ch;
          out.getContext("2d").drawImage(rotCanvas, cx, cy, cw, ch, 0, 0, cw, ch);
        }
      }

      if (upscale2x) {
        const scale = Math.min(2.0, 4096 / Math.max(out.width, out.height));
        if (scale > 1.05) {
          const up = document.createElement("canvas");
          up.width = Math.round(out.width * scale);
          up.height = Math.round(out.height * scale);
          const uctx = up.getContext("2d");
          uctx.imageSmoothingEnabled = true;
          uctx.imageSmoothingQuality = "high";
          uctx.drawImage(out, 0, 0, up.width, up.height);

          const sharpCanvas = document.createElement("canvas");
          const sr = new Renderer(sharpCanvas);
          sr.setImage(up);
          sr.render({ sharpen: 38, clarity: 14, lutIntensity: 0 }, { skipSpatial: false });
          return sharpCanvas;
        }
      }
      return out;
    }

    bakeCubeFile(title, state, profileLut, creativeLut, size = 33) {
      const off = document.createElement("canvas");
      off.width = size * size;
      off.height = size;
      const r = new Renderer(off);

      const idData = new Uint8Array(size * size * size * 4);
      const inv = 1 / (size - 1);
      for (let g = 0; g < size; g++) {
        for (let b = 0; b < size; b++) {
          for (let rr = 0; rr < size; rr++) {
            const x = b * size + rr;
            const idx = (g * size * size + x) * 4;
            idData[idx] = Math.round(rr * inv * 255);
            idData[idx + 1] = Math.round(g * inv * 255);
            idData[idx + 2] = Math.round(b * inv * 255);
            idData[idx + 3] = 255;
          }
        }
      }

      const gl = r.gl;
      r.imgWidth = size * size;
      r.imgHeight = size;
      r._resizeFBO(size * size, size);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, r.imageTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size * size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, idData);
      r.hasImage = true;

      r.setProfileLUT(profileLut);
      r.setCreativeLUT(creativeLut);
      r.render(state, { skipSpatial: true });

      const pixels = new Uint8Array(size * size * size * 4);
      gl.readPixels(0, 0, size * size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);

      const lines = [
        `# Exported from NDL Studio Pro`,
        `TITLE "${title.replace(/"/g, "'")}"`,
        `LUT_3D_SIZE ${size}`,
        `DOMAIN_MIN 0.0 0.0 0.0`,
        `DOMAIN_MAX 1.0 1.0 1.0`,
        ``,
      ];
      for (let b = 0; b < size; b++) {
        for (let g = 0; g < size; g++) {
          const readY = size - 1 - g;
          for (let rr = 0; rr < size; rr++) {
            const x = b * size + rr;
            const idx = (readY * size * size + x) * 4;
            lines.push(`${(pixels[idx] / 255).toFixed(6)} ${(pixels[idx + 1] / 255).toFixed(6)} ${(pixels[idx + 2] / 255).toFixed(6)}`);
          }
        }
      }
      return lines.join("\n");
    }
  }

  return { Renderer };
})();
