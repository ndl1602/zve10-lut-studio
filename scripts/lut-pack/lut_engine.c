/*
 * Lumina Studio — High-Speed 3D LUT (.cube) Color Engine
 * Compiles with: gcc -O3 -lm lut_engine.c -o lut_engine
 *
 * Reads TSV rows from stdin (one preset per line) and writes spec-compliant
 * Adobe Cube LUT 1.0 files (R-fastest order) in 17x17x17 and/or 33x33x33.
 */

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define PI 3.14159265358979323846
#define CURVE_LUT_N 1024

static inline double clamp01(double x) {
    return x < 0.0 ? 0.0 : (x > 1.0 ? 1.0 : x);
}

static inline double smoothstep(double e0, double e1, double x) {
    if (e1 == e0) return 0.0;
    double t = clamp01((x - e0) / (e1 - e0));
    return t * t * (3.0 - 2.0 * t);
}

static void build_monotone_curve(const double *xs, const double *ys, int n, double *out) {
    if (n <= 2) {
        double dx = (xs[1] - xs[0]);
        double slope = dx != 0.0 ? (ys[1] - ys[0]) / dx : 0.0;
        for (int i = 0; i < CURVE_LUT_N; i++) {
            double x = (double)i / (CURVE_LUT_N - 1);
            out[i] = clamp01(ys[0] + slope * (x - xs[0]));
        }
        return;
    }
    double d[16], m[16];
    for (int i = 0; i < n - 1; i++) {
        d[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
    }
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for (int i = 1; i < n - 1; i++) {
        m[i] = (d[i - 1] * d[i] <= 0.0) ? 0.0 : 0.5 * (d[i - 1] + d[i]);
    }
    for (int i = 0; i < n - 1; i++) {
        if (fabs(d[i]) < 1e-9) {
            m[i] = 0.0;
            m[i + 1] = 0.0;
        } else {
            double a = m[i] / d[i];
            double b = m[i + 1] / d[i];
            double s = hypot(a, b);
            if (s > 3.0) {
                double t = 3.0 / s;
                m[i] = t * a * d[i];
                m[i + 1] = t * b * d[i];
            }
        }
    }
    int seg = 0;
    for (int i = 0; i < CURVE_LUT_N; i++) {
        double x = (double)i / (CURVE_LUT_N - 1);
        while (seg < n - 2 && x > xs[seg + 1]) seg++;
        double h = xs[seg + 1] - xs[seg];
        double t = h > 0.0 ? (x - xs[seg]) / h : 0.0;
        double t2 = t * t, t3 = t2 * t;
        double y = (2 * t3 - 3 * t2 + 1) * ys[seg]
                 + (t3 - 2 * t2 + t) * h * m[seg]
                 + (-2 * t3 + 3 * t2) * ys[seg + 1]
                 + (t3 - t2) * h * m[seg + 1];
        out[i] = clamp01(y);
    }
}

static inline double sample_1d(const double *tab, double x) {
    x = clamp01(x);
    double pos = x * (CURVE_LUT_N - 1);
    int i = (int)pos;
    if (i >= CURVE_LUT_N - 1) return tab[CURVE_LUT_N - 1];
    double f = pos - i;
    return tab[i] * (1.0 - f) + tab[i + 1] * f;
}

static void rgb_to_hsl(double r, double g, double b, double *oh, double *os, double *ol) {
    double mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
    double mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
    double l = 0.5 * (mx + mn);
    double d = mx - mn;
    if (d < 1e-7) {
        *oh = 0.0; *os = 0.0; *ol = l;
        return;
    }
    double denom = 1.0 - fabs(2.0 * l - 1.0);
    double s = denom > 1e-7 ? d / denom : 0.0;
    double h;
    if (mx == r) h = fmod((g - b) / d, 6.0);
    else if (mx == g) h = (b - r) / d + 2.0;
    else h = (r - g) / d + 4.0;
    h *= 60.0;
    if (h < 0.0) h += 360.0;
    *oh = h; *os = clamp01(s); *ol = l;
}

static void hsl_to_rgb(double h, double s, double l, double *or_, double *og, double *ob) {
    if (s < 1e-7) {
        *or_ = l; *og = l; *ob = l;
        return;
    }
    h = fmod(h, 360.0);
    if (h < 0.0) h += 360.0;
    double hp = h / 60.0;
    double c = (1.0 - fabs(2.0 * l - 1.0)) * s;
    double x = c * (1.0 - fabs(fmod(hp, 2.0) - 1.0));
    double m = l - 0.5 * c;
    double r = 0, g = 0, b = 0;
    if (hp < 1.0) { r = c; g = x; }
    else if (hp < 2.0) { r = x; g = c; }
    else if (hp < 3.0) { g = c; b = x; }
    else if (hp < 4.0) { g = x; b = c; }
    else if (hp < 5.0) { r = x; b = c; }
    else { r = c; b = x; }
    *or_ = clamp01(r + m);
    *og  = clamp01(g + m);
    *ob  = clamp01(b + m);
}

static inline double ang_dist(double a, double b) {
    double d = fabs(a - b);
    d = fmod(d, 360.0);
    return d > 180.0 ? 360.0 - d : d;
}

static void hue_to_tint(double deg, double *tr, double *tg, double *tb) {
    double r, g, b;
    hsl_to_rgb(deg, 1.0, 0.5, &r, &g, &b);
    *tr = r - 0.5; *tg = g - 0.5; *tb = b - 0.5;
}

static int parse_curve(const char *str, double *xs, double *ys) {
    int n = 0;
    const char *p = str;
    while (*p && n < 16) {
        int x = 0, y = 0;
        if (sscanf(p, "%d,%d", &x, &y) == 2) {
            xs[n] = x / 255.0;
            ys[n] = y / 255.0;
            n++;
        }
        const char *semi = strchr(p, ';');
        if (!semi) break;
        p = semi + 1;
    }
    return n;
}

static const double HSL_CENTERS[8] = {0.0, 30.0, 60.0, 120.0, 180.0, 235.0, 280.0, 325.0};

int main(void) {
    static char line[8192];
    int count = 0;
    while (fgets(line, sizeof(line), stdin)) {
        size_t len = strlen(line);
        while (len > 0 && (line[len - 1] == '\n' || line[len - 1] == '\r')) line[--len] = '\0';
        if (len == 0) continue;

        /* Tab-separated fields:
         * 0: out_path, 1: title, 2: size, 3: grayscale
         * 4: exp, 5: con, 6: hi, 7: sh, 8: wh, 9: bl, 10: vib, 11: sat
         * 12..19: hsl_h[8], 20..27: hsl_s[8], 28..35: hsl_l[8], 36..43: gray_mixer[8]
         * 44..54: cg_sh_h, cg_sh_s, cg_sh_l, cg_mid_h, cg_mid_s, cg_mid_l, cg_hi_h, cg_hi_s, cg_hi_l, cg_blend, cg_bal
         * 55: curve_rgb, 56: curve_r, 57: curve_g, 58: curve_b
         */
        char *toks[64];
        int nt = 0;
        char *cur = line;
        while (nt < 64) {
            toks[nt++] = cur;
            char *tab = strchr(cur, '\t');
            if (!tab) break;
            *tab = '\0';
            cur = tab + 1;
        }
        if (nt < 59) {
            fprintf(stderr, "Malformed input row (%d cols)\n", nt);
            return 1;
        }

        const char *out_path = toks[0];
        const char *title = toks[1];
        int size = atoi(toks[2]);
        int is_gray = atoi(toks[3]);
        double exp_v = atof(toks[4]);
        double con_v = atof(toks[5]) / 100.0;
        double hi_v  = atof(toks[6]) / 100.0;
        double sh_v  = atof(toks[7]) / 100.0;
        double wh_v  = atof(toks[8]) / 100.0;
        double bl_v  = atof(toks[9]) / 100.0;
        double vib_v = atof(toks[10]) / 100.0;
        double sat_v = atof(toks[11]) / 100.0;

        double hsl_h[8], hsl_s[8], hsl_l[8], gm[8];
        for (int i = 0; i < 8; i++) {
            hsl_h[i] = atof(toks[12 + i]);
            hsl_s[i] = atof(toks[20 + i]);
            hsl_l[i] = atof(toks[28 + i]);
            gm[i]    = atof(toks[36 + i]);
        }

        double sh_tr, sh_tg, sh_tb, mid_tr, mid_tg, mid_tb, hi_tr, hi_tg, hi_tb;
        hue_to_tint(atof(toks[44]), &sh_tr, &sh_tg, &sh_tb);
        double sh_sat  = atof(toks[45]) / 100.0 * 0.22;
        double sh_lum  = atof(toks[46]) / 100.0 * 0.12;
        hue_to_tint(atof(toks[47]), &mid_tr, &mid_tg, &mid_tb);
        double mid_sat = atof(toks[48]) / 100.0 * 0.18;
        double mid_lum = atof(toks[49]) / 100.0 * 0.10;
        hue_to_tint(atof(toks[50]), &hi_tr, &hi_tg, &hi_tb);
        double hi_sat  = atof(toks[51]) / 100.0 * 0.20;
        double hi_lum  = atof(toks[52]) / 100.0 * 0.10;
        double blend   = atof(toks[53]) / 100.0;
        double bal     = atof(toks[54]) / 100.0 * 0.22;
        double mid_pivot = clamp01(0.5 - bal);

        double xs[16], ys[16];
        double c_rgb[CURVE_LUT_N], c_r[CURVE_LUT_N], c_g[CURVE_LUT_N], c_b[CURVE_LUT_N];
        build_monotone_curve(xs, ys, parse_curve(toks[55], xs, ys), c_rgb);
        build_monotone_curve(xs, ys, parse_curve(toks[56], xs, ys), c_r);
        build_monotone_curve(xs, ys, parse_curve(toks[57], xs, ys), c_g);
        build_monotone_curve(xs, ys, parse_curve(toks[58], xs, ys), c_b);

        double exp_gain = pow(2.0, exp_v * 0.65);
        double tone_1d[CURVE_LUT_N];
        for (int i = 0; i < CURVE_LUT_N; i++) {
            double v = (double)i / (CURVE_LUT_N - 1);
            double lin = pow(v, 2.2) * exp_gain;
            if (lin > 0.85) lin = 0.85 + (lin - 0.85) / (1.0 + 1.8 * (lin - 0.85));
            v = pow(clamp01(lin), 1.0 / 2.2);
            double sh_m = (1.0 - smoothstep(0.0, 0.55, v)) * (smoothstep(0.0, 0.08, v) * 0.85 + 0.15);
            double hi_m = smoothstep(0.45, 1.0, v) * (1.0 - smoothstep(0.95, 1.0, v) * 0.35);
            v = clamp01(v + sh_v * 0.20 * sh_m + hi_v * 0.18 * hi_m);
            v = clamp01(v + bl_v * 0.09 * (1.0 - v) * (1.0 - v) + wh_v * 0.09 * v * v);
            if (fabs(con_v) > 1e-6) {
                v = clamp01(v + con_v * 0.35 * sin(2.0 * PI * v) * -0.18);
                v = clamp01((v - 0.5) * (1.0 + con_v * 0.38) + 0.5);
            }
            tone_1d[i] = v;
        }

        FILE *fp = fopen(out_path, "wb");
        if (!fp) {
            perror(out_path);
            return 1;
        }
        fprintf(fp, "TITLE \"%s\"\n", title);
        fprintf(fp, "# Lumina Studio Mega Collection v3.0 (Rec.709 / sRGB)\n");
        fprintf(fp, "DOMAIN_MIN 0.0 0.0 0.0\n");
        fprintf(fp, "DOMAIN_MAX 1.0 1.0 1.0\n");
        fprintf(fp, "LUT_3D_SIZE %d\n\n", size);

        double inv = 1.0 / (size - 1);
        double spread = 0.22 + 0.28 * blend;
        double e_sh0 = mid_pivot - spread > 0.0 ? mid_pivot - spread : 0.0;
        double e_sh1 = mid_pivot + spread * 0.4 < 1.0 ? mid_pivot + spread * 0.4 : 1.0;
        double e_hi0 = mid_pivot - spread * 0.4 > 0.0 ? mid_pivot - spread * 0.4 : 0.0;
        double e_hi1 = mid_pivot + spread < 1.0 ? mid_pivot + spread : 1.0;
        double mid_den = spread * 1.1 > 0.25 ? spread * 1.1 : 0.25;

        for (int bi = 0; bi < size; bi++) {
            double b_in = sample_1d(c_b, sample_1d(c_rgb, sample_1d(tone_1d, bi * inv)));
            for (int gi = 0; gi < size; gi++) {
                double g_in = sample_1d(c_g, sample_1d(c_rgb, sample_1d(tone_1d, gi * inv)));
                for (int ri = 0; ri < size; ri++) {
                    double r = sample_1d(c_r, sample_1d(c_rgb, sample_1d(tone_1d, ri * inv)));
                    double g = g_in;
                    double b = b_in;

                    double h, s, l;
                    rgb_to_hsl(r, g, b, &h, &s, &l);

                    if (is_gray) {
                        double lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
                        if (s > 1e-4) {
                            double shift = 0.0;
                            for (int c = 0; c < 8; c++) {
                                if (gm[c] != 0.0) {
                                    double dist = ang_dist(h, HSL_CENTERS[c]);
                                    if (dist < 48.0) {
                                        double w = 0.5 * (1.0 + cos(PI * dist / 48.0));
                                        shift += w * (gm[c] / 100.0);
                                    }
                                }
                            }
                            lum = clamp01(lum + shift * s * 0.30);
                        }
                        r = g = b = lum;
                    } else {
                        if (s > 1e-4) {
                            double dh = 0.0, ds = 0.0, dl = 0.0;
                            for (int c = 0; c < 8; c++) {
                                if (hsl_h[c] != 0.0 || hsl_s[c] != 0.0 || hsl_l[c] != 0.0) {
                                    double dist = ang_dist(h, HSL_CENTERS[c]);
                                    if (dist < 48.0) {
                                        double w = 0.5 * (1.0 + cos(PI * dist / 48.0));
                                        dh += w * (hsl_h[c] * 0.30);
                                        ds += w * (hsl_s[c] / 100.0);
                                        dl += w * (hsl_l[c] / 100.0);
                                    }
                                }
                            }
                            h = fmod(h + dh + 360.0, 360.0);
                            s = clamp01(s * (1.0 + ds * 0.65));
                            l = clamp01(l + dl * s * 0.22);
                        }
                        if (fabs(vib_v) > 1e-6 || fabs(sat_v) > 1e-6) {
                            double skin_prot = (h >= 12.0 && h <= 48.0) ? 0.45 : 1.0;
                            double vib_boost = vib_v * (1.0 - s) * 0.65 * skin_prot;
                            s = clamp01(s * (1.0 + sat_v * 0.65) + vib_boost * s);
                        }
                        hsl_to_rgb(h, s, l, &r, &g, &b);
                    }

                    double lum_n = 0.2126 * r + 0.7152 * g + 0.0722 * b;
                    double w_sh = 1.0 - smoothstep(e_sh0, e_sh1, lum_n);
                    double w_hi = smoothstep(e_hi0, e_hi1, lum_n);
                    double w_mid = clamp01(1.0 - fabs(lum_n - mid_pivot) / mid_den);
                    double ef = smoothstep(0.0, 0.08, lum_n) * (1.0 - smoothstep(0.92, 1.0, lum_n) * 0.6);

                    double lum_add = sh_lum * w_sh + mid_lum * w_mid + hi_lum * w_hi;
                    r = clamp01(r + (sh_tr * sh_sat * w_sh + mid_tr * mid_sat * w_mid + hi_tr * hi_sat * w_hi) * ef + lum_add);
                    g = clamp01(g + (sh_tg * sh_sat * w_sh + mid_tg * mid_sat * w_mid + hi_tg * hi_sat * w_hi) * ef + lum_add);
                    b = clamp01(b + (sh_tb * sh_sat * w_sh + mid_tb * mid_sat * w_mid + hi_tb * hi_sat * w_hi) * ef + lum_add);

                    fprintf(fp, "%.6f %.6f %.6f\n", r, g, b);
                }
            }
        }
        fclose(fp);
        count++;
    }
    printf("LUT engine generated %d .cube files.\n", count);
    return 0;
}
