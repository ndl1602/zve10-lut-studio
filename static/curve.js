/**
 * NDL Studio Pro — Interactive 5-Point RGB / R / G / B Tone Curve Widget
 * Generates a smooth 256x1 RGBA 1D Curve LUT texture for real-time 60fps WebGL grading.
 */

window.ToneCurveWidget = (() => {
  const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);

  // Monotone cubic Hermite spline (Fritsch-Carlson) so curves never overshoot awkwardly
  function evalSpline(points, x) {
    const n = points.length;
    if (x <= points[0].x) return clamp(points[0].y);
    if (x >= points[n - 1].x) return clamp(points[n - 1].y);

    const dx = [], dy = [], m = [];
    for (let i = 0; i < n - 1; i++) {
      dx.push(Math.max(1e-4, points[i + 1].x - points[i].x));
      dy.push(points[i + 1].y - points[i].y);
      m.push(dy[i] / dx[i]);
    }

    const tangents = new Array(n);
    tangents[0] = m[0];
    tangents[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) {
      if (m[i - 1] * m[i] <= 0) tangents[i] = 0;
      else tangents[i] = (m[i - 1] + m[i]) * 0.5;
    }

    let i = 0;
    while (i < n - 2 && x > points[i + 1].x) i++;
    const h = dx[i];
    const t = (x - points[i].x) / h;
    const t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;

    return clamp(
      h00 * points[i].y + h10 * h * tangents[i] + h01 * points[i + 1].y + h11 * h * tangents[i + 1]
    );
  }

  function defaultCurves() {
    const mk = () => [
      { x: 0.0, y: 0.0 },
      { x: 0.25, y: 0.25 },
      { x: 0.5, y: 0.5 },
      { x: 0.75, y: 0.75 },
      { x: 1.0, y: 1.0 },
    ];
    return { rgb: mk(), r: mk(), g: mk(), b: mk() };
  }

  function buildCurveTextureData(curves) {
    const data = new Uint8Array(256 * 4);
    const c = curves || defaultCurves();
    for (let i = 0; i < 256; i++) {
      const x = i / 255;
      const master = evalSpline(c.rgb, x);
      const rOut = evalSpline(c.r, master);
      const gOut = evalSpline(c.g, master);
      const bOut = evalSpline(c.b, master);
      data[i * 4] = Math.round(rOut * 255);
      data[i * 4 + 1] = Math.round(gOut * 255);
      data[i * 4 + 2] = Math.round(bOut * 255);
      data[i * 4 + 3] = 255;
    }
    return data;
  }

  function isCurveModified(curves) {
    if (!curves) return false;
    for (const ch of ["rgb", "r", "g", "b"]) {
      const pts = curves[ch] || [];
      for (const p of pts) {
        if (Math.abs(p.y - p.x) > 0.005) return true;
      }
    }
    return false;
  }

  class Editor {
    constructor(canvas, onChange, onCommit) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.onChange = onChange;
      this.onCommit = onCommit;
      this.channel = "rgb";
      this.curves = defaultCurves();
      this.dragIdx = -1;

      this._bindEvents();
      this.draw();
    }

    setChannel(ch) {
      this.channel = ch;
      this.draw();
    }

    setCurves(curves) {
      this.curves = curves ? JSON.parse(JSON.stringify(curves)) : defaultCurves();
      this.draw();
    }

    resetChannel() {
      this.curves[this.channel] = defaultCurves()[this.channel];
      this.draw();
      this.onChange(this.curves);
      this.onCommit();
    }

    applyPreset(presetName) {
      const presets = {
        linear: [0, 0.25, 0.5, 0.75, 1.0],
        "med-s": [0, 0.21, 0.5, 0.79, 1.0],
        "strong-s": [0, 0.16, 0.5, 0.84, 1.0],
        matte: [0.07, 0.23, 0.5, 0.78, 0.96],
        crisp: [0, 0.27, 0.54, 0.81, 1.0],
      };
      const ys = presets[presetName] || presets.linear;
      const xs = [0, 0.25, 0.5, 0.75, 1.0];
      this.curves.rgb = xs.map((x, i) => ({ x, y: ys[i] }));
      this.draw();
      this.onChange(this.curves);
      this.onCommit();
    }

    _getNormCoords(e) {
      const rect = this.canvas.getBoundingClientRect();
      const x = clamp((e.clientX - rect.left) / rect.width);
      const y = clamp(1 - (e.clientY - rect.top) / rect.height);
      return { x, y };
    }

    _bindEvents() {
      this.canvas.addEventListener("pointerdown", (e) => {
        const { x, y } = this._getNormCoords(e);
        const pts = this.curves[this.channel];
        let best = -1, bestD = 0.14;
        pts.forEach((p, idx) => {
          const d = Math.hypot(p.x - x, p.y - y);
          if (d < bestD) { bestD = d; best = idx; }
        });
        if (best !== -1) {
          this.dragIdx = best;
          this.canvas.setPointerCapture(e.pointerId);
        }
      });

      this.canvas.addEventListener("pointermove", (e) => {
        if (this.dragIdx === -1) return;
        const { y } = this._getNormCoords(e);
        const pts = this.curves[this.channel];
        pts[this.dragIdx].y = clamp(y, 0, 1);
        this.draw();
        this.onChange(this.curves);
      });

      const finish = () => {
        if (this.dragIdx !== -1) {
          this.dragIdx = -1;
          this.onCommit();
        }
      };
      this.canvas.addEventListener("pointerup", finish);
      this.canvas.addEventListener("pointercancel", finish);
      this.canvas.addEventListener("dblclick", () => this.resetChannel());
    }

    draw() {
      const ctx = this.ctx;
      const W = this.canvas.width;
      const H = this.canvas.height;
      ctx.clearRect(0, 0, W, H);

      // Subtle dark glass grid
      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo((W * i) / 4, 0); ctx.lineTo((W * i) / 4, H);
        ctx.moveTo(0, (H * i) / 4); ctx.lineTo(W, (H * i) / 4);
        ctx.stroke();
      }
      // Diagonal reference line
      ctx.strokeStyle = "rgba(255,255,255,0.14)";
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(W, 0); ctx.stroke();
      ctx.setLineDash([]);

      // Draw inactive channels faintly
      const colors = { rgb: "#f8fafc", r: "#ef4444", g: "#22c55e", b: "#3b82f6" };
      for (const ch of ["r", "g", "b", "rgb"]) {
        if (ch === this.channel) continue;
        this._strokeCurve(this.curves[ch], colors[ch], 0.22, 1.2);
      }

      // Active channel curve
      const activePts = this.curves[this.channel];
      this._strokeCurve(activePts, colors[this.channel], 0.96, 2.4);

      // Control nodes
      activePts.forEach((p, idx) => {
        const px = p.x * W;
        const py = (1 - p.y) * H;
        ctx.beginPath();
        ctx.arc(px, py, idx === this.dragIdx ? 6 : 4.5, 0, Math.PI * 2);
        ctx.fillStyle = "#0b0d14";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = colors[this.channel];
        ctx.stroke();
      });
    }

    _strokeCurve(pts, color, alpha, width) {
      const ctx = this.ctx;
      const W = this.canvas.width, H = this.canvas.height;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = 0; i <= 64; i++) {
        const x = i / 64;
        const y = evalSpline(pts, x);
        const px = x * W, py = (1 - y) * H;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  return {
    Editor,
    defaultCurves,
    buildCurveTextureData,
    isCurveModified,
  };
})();
