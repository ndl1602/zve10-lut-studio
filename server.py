#!/usr/bin/env python3
"""
ZV-E10 LUT Studio — Local Server for PC & Mobile
Serves the WebGL 3D LUT photo editor on localhost and LAN,
decodes Sony RAW (.ARW) files via rawpy (with embedded-JPEG fallback),
and persists custom .cube LUTs across PC & Phone.
"""

import io
import json
import mimetypes
import os
import re
import socket
import struct
import sys
import tempfile
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
LUTS_DIR = BASE_DIR / "luts"
LUTS_DIR.mkdir(exist_ok=True)

PORT = int(os.environ.get("ZVE10_PORT", "8787"))

# Optional high-precision RAW + image libraries
try:
    import rawpy
    HAS_RAWPY = True
except Exception:
    rawpy = None
    HAS_RAWPY = False

try:
    from PIL import Image, ExifTags
    HAS_PIL = True
except Exception:
    Image = None
    ExifTags = None
    HAS_PIL = False


def get_lan_ips():
    """Return likely LAN IPv4 addresses for phone access on the same Wi-Fi."""
    ips = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.settimeout(0.5)
        s.connect(("8.8.8.8", 80))
        primary = s.getsockname()[0]
        s.close()
        if primary and not primary.startswith("127."):
            ips.append(primary)
    except Exception:
        pass

    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith("127.") and not ip.startswith("169.254.") and ip not in ips:
                ips.append(ip)
    except Exception:
        pass
    return ips


def sanitize_lut_name(name: str) -> str:
    name = os.path.basename(name or "custom.cube")
    name = re.sub(r"[^a-zA-Z0-9._\-\s()]", "_", name).strip()
    if not name.lower().endswith(".cube"):
        name += ".cube"
    return name


def extract_embedded_jpeg_from_raw(raw_bytes: bytes) -> bytes | None:
    """
    Fallback extractor: Sony .ARW (and most RAW formats) embed a large JPEG preview.
    Scans for SOI (FFD8FFE0/E1) .. EOI (FFD9) markers and returns the largest valid JPEG.
    """
    best = None
    pos = 0
    length = len(raw_bytes)
    while pos < length - 4:
        idx = raw_bytes.find(b"\xff\xd8\xff", pos)
        if idx == -1:
            break
        # Find next EOI after reasonable minimum size
        end = raw_bytes.find(b"\xff\xd9", idx + 1024)
        if end == -1:
            pos = idx + 3
            continue
        candidate = raw_bytes[idx : end + 2]
        if best is None or len(candidate) > len(best):
            best = candidate
        pos = end + 2
    return best


def extract_basic_exif(pil_img) -> dict:
    """Extract readable Sony EXIF fields (model, lens, focal, f-stop, shutter, ISO)."""
    meta = {}
    if not HAS_PIL or pil_img is None:
        return meta
    try:
        exif = pil_img.getexif()
        if not exif:
            return meta
        tag_map = {ExifTags.TAGS.get(k, k): v for k, v in exif.items()}
        if "Model" in tag_map:
            meta["camera"] = str(tag_map["Model"]).strip()
        if "Make" in tag_map and "camera" not in meta:
            meta["camera"] = str(tag_map["Make"]).strip()

        # ExifIFD sub-tags (0x8769)
        ifd = exif.get_ifd(0x8769) if hasattr(exif, "get_ifd") else {}
        if ifd:
            sub = {ExifTags.TAGS.get(k, k): v for k, v in ifd.items()}
            if "LensModel" in sub:
                meta["lens"] = str(sub["LensModel"]).strip()
            if "ISOSpeedRatings" in sub:
                meta["iso"] = f"ISO {sub['ISOSpeedRatings']}"
            if "FNumber" in sub:
                try:
                    fval = float(sub["FNumber"])
                    meta["aperture"] = f"f/{fval:.1f}"
                except Exception:
                    pass
            if "ExposureTime" in sub:
                try:
                    et = float(sub["ExposureTime"])
                    if et > 0 and et < 1:
                        meta["shutter"] = f"1/{int(round(1.0 / et))}s"
                    elif et >= 1:
                        meta["shutter"] = f"{et:.1f}s"
                except Exception:
                    pass
            if "FocalLength" in sub:
                try:
                    fl = float(sub["FocalLength"])
                    meta["focal"] = f"{int(round(fl))}mm"
                except Exception:
                    pass
    except Exception:
        pass
    return meta


def decode_raw_bytes(raw_bytes: bytes, filename: str, max_dim: int = 0) -> tuple[bytes, dict]:
    """Decode RAW bytes into JPEG bytes + EXIF metadata dict."""
    meta = {"filename": filename, "decoder": "embedded"}
    img = None

    # 1. Try true RAW demosaicing with rawpy
    if HAS_RAWPY and HAS_PIL:
        tmp_path = None
        try:
            suffix = Path(filename).suffix or ".arw"
            with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tf:
                tf.write(raw_bytes)
                tmp_path = tf.name

            with rawpy.imread(tmp_path) as raw:
                # Extract embedded thumbnail EXIF first if available
                try:
                    thumb = raw.extract_thumb()
                    if thumb.format == rawpy.ThumbFormat.JPEG:
                        with Image.open(io.BytesIO(thumb.data)) as t_img:
                            meta.update(extract_basic_exif(t_img))
                except Exception:
                    pass

                rgb = raw.postprocess(
                    use_camera_wb=True,
                    half_size=(max_dim > 0 and max_dim <= 2048),
                    no_auto_bright=False,
                    output_bps=8,
                )
            img = Image.fromarray(rgb)
            meta["decoder"] = "rawpy"
            meta["width"] = img.width
            meta["height"] = img.height
        except Exception as e:
            meta["rawpy_error"] = str(e)
            img = None
        finally:
            if tmp_path and os.path.exists(tmp_path):
                try:
                    os.unlink(tmp_path)
                except Exception:
                    pass

    # 2. Fallback: extract embedded JPEG from Sony .ARW
    if img is None:
        jpeg_bytes = extract_embedded_jpeg_from_raw(raw_bytes)
        if jpeg_bytes is None:
            raise ValueError("Không thể giải mã file RAW này (rawpy chưa cài hoặc file không hợp lệ).")
        if HAS_PIL:
            img = Image.open(io.BytesIO(jpeg_bytes))
            meta.update(extract_basic_exif(img))
            meta["width"] = img.width
            meta["height"] = img.height
        else:
            return jpeg_bytes, meta

    if max_dim > 0 and max(img.width, img.height) > max_dim:
        img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)

    out = io.BytesIO()
    img.convert("RGB").save(out, format="JPEG", quality=94, optimize=True)
    return out.getvalue(), meta


class StudioHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):
        sys.stderr.write(f"[Studio] {self.address_string()} - {format % args}\n")

    def _send_json(self, data, status=200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def _send_bytes(self, data: bytes, content_type: str, status=200, extra_headers=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Access-Control-Allow-Origin", "*")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Filename")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/info":
            ips = get_lan_ips()
            primary_url = f"http://{ips[0]}:{PORT}" if ips else f"http://localhost:{PORT}"
            luts = sorted([f.name for f in LUTS_DIR.glob("*.cube")])
            return self._send_json({
                "app": "ZV-E10 LUT Studio",
                "version": "1.0.0",
                "port": PORT,
                "lan_ips": ips,
                "mobile_url": primary_url,
                "rawpy_enabled": HAS_RAWPY,
                "pillow_enabled": HAS_PIL,
                "custom_luts": luts,
            })

        if path == "/api/luts":
            luts = []
            for f in sorted(LUTS_DIR.glob("*.cube")):
                luts.append({
                    "filename": f.name,
                    "name": f.stem.replace("_", " ").replace("-", " "),
                    "size": f.stat().st_size,
                })
            return self._send_json({"luts": luts})

        if path.startswith("/api/luts/"):
            fname = urllib.parse.unquote(path[len("/api/luts/"):])
            safe = sanitize_lut_name(fname)
            target = LUTS_DIR / safe
            if not target.exists() or not target.is_file():
                return self._send_json({"error": "LUT not found"}, 404)
            return self._send_bytes(target.read_bytes(), "text/plain; charset=utf-8")

        # Serve static files
        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        if rel.startswith("static/"):
            rel = rel[len("static/"):]
        target = (STATIC_DIR / rel).resolve()
        if not str(target).startswith(str(STATIC_DIR.resolve())) or not target.exists() or not target.is_file():
            # SPA fallback
            target = STATIC_DIR / "index.html"
            if not target.exists():
                return self._send_json({"error": "Not found"}, 404)

        ctype, _ = mimetypes.guess_type(str(target))
        if not ctype:
            ctype = "application/octet-stream"
        if target.suffix == ".js":
            ctype = "application/javascript; charset=utf-8"
        elif target.suffix == ".css":
            ctype = "text/css; charset=utf-8"
        elif target.suffix == ".html":
            ctype = "text/html; charset=utf-8"
        elif target.suffix == ".json":
            ctype = "application/json; charset=utf-8"

        return self._send_bytes(
            target.read_bytes(),
            ctype,
            extra_headers={"Cache-Control": "no-cache"},
        )

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length) if length > 0 else b""

        if path == "/api/luts/upload":
            raw_name = qs.get("name", [self.headers.get("X-Filename", "custom.cube")])[0]
            safe = sanitize_lut_name(urllib.parse.unquote(raw_name))
            text = body.decode("utf-8", errors="ignore")
            if "LUT_3D_SIZE" not in text and "LUT_1D_SIZE" not in text:
                return self._send_json({"error": "File .cube không hợp lệ (thiếu LUT_3D_SIZE)."}, 400)
            target = LUTS_DIR / safe
            target.write_bytes(body)
            return self._send_json({
                "ok": True,
                "filename": safe,
                "name": target.stem.replace("_", " ").replace("-", " "),
            })

        if path == "/api/decode-raw":
            filename = urllib.parse.unquote(self.headers.get("X-Filename", "photo.ARW"))
            max_dim = int(qs.get("max_dim", ["2400"])[0])
            try:
                jpeg_bytes, meta = decode_raw_bytes(body, filename, max_dim=max_dim)
                return self._send_bytes(
                    jpeg_bytes,
                    "image/jpeg",
                    extra_headers={
                        "X-Exif-Json": urllib.parse.quote(json.dumps(meta, ensure_ascii=False)),
                        "Access-Control-Expose-Headers": "X-Exif-Json",
                    },
                )
            except Exception as e:
                return self._send_json({"error": str(e)}, 400)

        return self._send_json({"error": "Unknown endpoint"}, 404)

    def do_DELETE(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path.startswith("/api/luts/"):
            fname = urllib.parse.unquote(path[len("/api/luts/"):])
            safe = sanitize_lut_name(fname)
            target = LUTS_DIR / safe
            if target.exists():
                target.unlink()
                return self._send_json({"ok": True})
            return self._send_json({"error": "Not found"}, 404)
        return self._send_json({"error": "Unknown endpoint"}, 404)


def main():
    ips = get_lan_ips()
    server = ThreadingHTTPServer(("0.0.0.0", PORT), StudioHandler)
    print("=" * 56)
    print("  SONY ZV-E10 LUT STUDIO — Sẵn sàng!")
    print(f"  PC:         http://localhost:{PORT}")
    for ip in ips:
        print(f"  Điện thoại: http://{ip}:{PORT}  (cùng Wi-Fi)")
    print(f"  Giải mã RAW (.ARW): {'rawpy (Full 16-bit)' if HAS_RAWPY else 'Embedded JPEG Fallback'}")
    print(f"  Thư mục LUTs: {LUTS_DIR}")
    print("=" * 56)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nĐã tắt ZV-E10 LUT Studio.")
        server.server_close()


if __name__ == "__main__":
    main()
