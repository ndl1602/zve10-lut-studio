#!/usr/bin/env python3
"""
NDL Studio PRO v3.0 — Standalone Windows PC Desktop App
- Serves bundled 449 Pro LUTs + 300 Lightroom Presets WebGL Studio on localhost & LAN Wi-Fi
- Native Sony .ARW / RAW decoding (rawpy + embedded JPEG + EXIF extraction)
- 1-click native save straight into ~/Pictures/NDLStudio/
- Launches dedicated frameless Desktop App window (Microsoft Edge / Google Chrome --app mode)
(c) 2026 Nguyễn Đức Lương — NDL Studio PRO
"""

import io
import json
import mimetypes
import os
import re
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DEFAULT_PORT = int(os.environ.get("NDLSTUDIO_PORT", "8787"))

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


def get_bundle_root() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)
    return Path(__file__).resolve().parent.parent


def get_static_dir() -> Path:
    root = get_bundle_root()
    if (root / "static").exists():
        return root / "static"
    return Path(__file__).resolve().parent.parent / "static"


def get_exports_dir() -> Path:
    d = Path.home() / "Pictures" / "NDLStudio"
    d.mkdir(parents=True, exist_ok=True)
    return d


def get_luts_dir() -> Path:
    d = get_exports_dir() / "CustomLUTs"
    d.mkdir(parents=True, exist_ok=True)
    return d


STATIC_DIR = get_static_dir()
EXPORTS_DIR = get_exports_dir()
LUTS_DIR = get_luts_dir()
ACTIVE_PORT = DEFAULT_PORT


def get_lan_ips():
    ips = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.settimeout(0.5)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        if ip and not ip.startswith("127."):
            ips.append(ip)
    except Exception:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith("127.") and not ip.startswith("169.254.") and ip not in ips:
                ips.append(ip)
    except Exception:
        pass
    return ips


def sanitize_filename(name: str, default_name: str = "NDLStudio_Export.jpg") -> str:
    clean = os.path.basename(name or default_name)
    clean = re.sub(r"[^a-zA-Z0-9._\-\s()]", "_", clean).strip()
    return clean or default_name


def sanitize_lut_name(name: str) -> str:
    clean = sanitize_filename(name, "custom.cube")
    if not clean.lower().endswith(".cube"):
        clean += ".cube"
    return clean


def extract_embedded_jpeg_from_raw(raw_bytes: bytes):
    best = None
    pos = 0
    length = len(raw_bytes)
    while pos < length - 4:
        idx = raw_bytes.find(b"\xff\xd8\xff", pos)
        if idx == -1:
            break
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
        elif "Make" in tag_map:
            meta["camera"] = str(tag_map["Make"]).strip()
        ifd = exif.get_ifd(0x8769) if hasattr(exif, "get_ifd") else {}
        if ifd:
            sub = {ExifTags.TAGS.get(k, k): v for k, v in ifd.items()}
            if "LensModel" in sub:
                meta["lens"] = str(sub["LensModel"]).strip()
            if "ISOSpeedRatings" in sub:
                meta["iso"] = f"ISO {sub['ISOSpeedRatings']}"
            if "FNumber" in sub:
                try:
                    meta["aperture"] = f"f/{float(sub['FNumber']):.1f}"
                except Exception:
                    pass
            if "ExposureTime" in sub:
                try:
                    et = float(sub["ExposureTime"])
                    meta["shutter"] = f"1/{int(round(1.0 / et))}s" if 0 < et < 1 else f"{et:.1f}s"
                except Exception:
                    pass
            if "FocalLength" in sub:
                try:
                    meta["focal"] = f"{int(round(float(sub['FocalLength'])))}mm"
                except Exception:
                    pass
    except Exception:
        pass
    return meta


def decode_raw_bytes(raw_bytes: bytes, filename: str, max_dim: int = 0):
    meta = {"filename": filename, "decoder": "embedded"}
    img = None

    if HAS_RAWPY and HAS_PIL:
        tmp_path = None
        try:
            suffix = Path(filename).suffix or ".arw"
            with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tf:
                tf.write(raw_bytes)
                tmp_path = tf.name
            with rawpy.imread(tmp_path) as raw:
                try:
                    thumb = raw.extract_thumb()
                    if thumb.format == rawpy.ThumbFormat.JPEG:
                        with Image.open(io.BytesIO(thumb.data)) as t_img:
                            meta.update(extract_basic_exif(t_img))
                except Exception:
                    pass
                rgb = raw.postprocess(
                    use_camera_wb=True,
                    half_size=(0 < max_dim <= 2048),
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

    if img is None:
        jpeg_bytes = extract_embedded_jpeg_from_raw(raw_bytes)
        if jpeg_bytes is None:
            raise ValueError("Không thể giải mã file RAW này.")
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


PC_BRIDGE_JS = """
<script>
(function(){
  window.NDL_PLATFORM = 'pc';
  window.NDL_TIER = 'pro';
  window.NDL_SAVE_LABEL = '📁 Pictures/NDLStudio';
  window.NDLSaveBlob = async function(blob, filename){
    var name = filename || ('NDLStudio_' + Date.now() + '.jpg');
    var res = await fetch('/api/pc/save-file?name=' + encodeURIComponent(name), {
      method: 'POST',
      headers: { 'Content-Type': blob.type || 'application/octet-stream' },
      body: blob
    });
    if (!res.ok) throw new Error('Không lưu được file trên PC');
    return await res.json();
  };
})();
</script>
"""


class NDLDesktopHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):
        pass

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
            primary_url = f"http://{ips[0]}:{ACTIVE_PORT}" if ips else f"http://127.0.0.1:{ACTIVE_PORT}"
            return self._send_json({
                "app": "NDL Studio PRO Desktop",
                "version": "3.0.0",
                "port": ACTIVE_PORT,
                "lan_ips": ips,
                "mobile_url": primary_url,
                "exports_dir": str(EXPORTS_DIR),
                "rawpy_enabled": HAS_RAWPY,
                "pillow_enabled": HAS_PIL,
                "custom_luts": sorted([f.name for f in LUTS_DIR.glob("*.cube")]),
            })

        if path == "/api/luts":
            luts = [
                {
                    "filename": f.name,
                    "name": f.stem.replace("_", " ").replace("-", " "),
                    "size": f.stat().st_size,
                }
                for f in sorted(LUTS_DIR.glob("*.cube"))
            ]
            return self._send_json({"luts": luts})

        if path.startswith("/api/luts/"):
            fname = urllib.parse.unquote(path[len("/api/luts/"):])
            target = LUTS_DIR / sanitize_lut_name(fname)
            if not target.exists():
                return self._send_json({"error": "LUT not found"}, 404)
            return self._send_bytes(target.read_bytes(), "text/plain; charset=utf-8")

        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        if rel.startswith("static/"):
            rel = rel[len("static/"):]
        target = (STATIC_DIR / rel).resolve()
        if not str(target).startswith(str(STATIC_DIR.resolve())) or not target.exists() or not target.is_file():
            target = STATIC_DIR / "index.html"
            if not target.exists():
                return self._send_json({"error": "Not found"}, 404)

        data = target.read_bytes()
        if target.name == "index.html":
            html = data.decode("utf-8")
            if "NDL_PLATFORM" not in html:
                html = html.replace('<script src="./luts.js', PC_BRIDGE_JS + '<script src="./luts.js', 1)
            data = html.encode("utf-8")
            return self._send_bytes(data, "text/html; charset=utf-8", extra_headers={"Cache-Control": "no-cache"})

        ctype, _ = mimetypes.guess_type(str(target))
        if target.suffix == ".js":
            ctype = "application/javascript; charset=utf-8"
        elif target.suffix == ".css":
            ctype = "text/css; charset=utf-8"
        elif target.suffix == ".json":
            ctype = "application/json; charset=utf-8"
        elif target.suffix == ".svg":
            ctype = "image/svg+xml"
        elif not ctype:
            ctype = "application/octet-stream"

        return self._send_bytes(data, ctype, extra_headers={"Cache-Control": "no-cache"})

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length) if length > 0 else b""

        if path == "/api/pc/save-file":
            raw_name = qs.get("name", ["NDLStudio_Export.jpg"])[0]
            safe = sanitize_filename(urllib.parse.unquote(raw_name))
            out_path = EXPORTS_DIR / safe
            if out_path.exists():
                stem, suf = out_path.stem, out_path.suffix
                out_path = EXPORTS_DIR / f"{stem}_{int(time.time())}{suf}"
            out_path.write_bytes(body)
            return self._send_json({"ok": True, "path": str(out_path), "filename": out_path.name})

        if path == "/api/luts/upload":
            raw_name = qs.get("name", [self.headers.get("X-Filename", "custom.cube")])[0]
            safe = sanitize_lut_name(urllib.parse.unquote(raw_name))
            text = body.decode("utf-8", errors="ignore")
            if "LUT_3D_SIZE" not in text and "LUT_1D_SIZE" not in text:
                return self._send_json({"error": "File .cube không hợp lệ."}, 400)
            target = LUTS_DIR / safe
            target.write_bytes(body)
            return self._send_json({"ok": True, "filename": safe, "name": target.stem.replace("_", " ").replace("-", " ")})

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
            target = LUTS_DIR / sanitize_lut_name(fname)
            if target.exists():
                target.unlink()
                return self._send_json({"ok": True})
            return self._send_json({"error": "Not found"}, 404)
        return self._send_json({"error": "Unknown endpoint"}, 404)


def is_port_alive(port: int) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.35):
            return True
    except Exception:
        return False


def launch_desktop_window(url: str):
    candidates = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ]
    profile_dir = Path.home() / "AppData" / "Local" / "NDLStudio" / "BrowserProfile"
    profile_dir.mkdir(parents=True, exist_ok=True)
    for exe in candidates:
        if os.path.exists(exe):
            try:
                return subprocess.Popen([
                    exe,
                    f"--app={url}",
                    "--window-size=1400,880",
                    f"--user-data-dir={profile_dir}",
                ])
            except Exception:
                pass
    webbrowser.open(url)
    return None


def main():
    global ACTIVE_PORT
    headless = "--headless" in sys.argv

    # If an existing NDL Studio PC instance is already listening on DEFAULT_PORT, just open a window and exit
    if is_port_alive(DEFAULT_PORT) and not headless:
        launch_desktop_window(f"http://127.0.0.1:{DEFAULT_PORT}/index.html")
        return

    server = None
    for port in (DEFAULT_PORT, 0):
        try:
            server = ThreadingHTTPServer(("0.0.0.0", port), NDLDesktopHandler)
            ACTIVE_PORT = server.server_address[1]
            break
        except OSError:
            continue

    if server is None:
        return

    url = f"http://127.0.0.1:{ACTIVE_PORT}/index.html"
    if not headless:
        threading.Timer(0.25, lambda: launch_desktop_window(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
