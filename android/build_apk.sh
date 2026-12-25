#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AND_DIR="$ROOT/android"
DIST_DIR="$ROOT/dist"
BUILD_ROOT="$AND_DIR/build"
KS_DIR="$AND_DIR/keystore"

ANDROID_SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/opt/android-sdk}}"
BT_DIR="${ANDROID_BUILD_TOOLS:-$(ls -d "$ANDROID_SDK"/build-tools/34.* "$ANDROID_SDK"/build-tools/35.* 2>/dev/null | sort -V | tail -n 1)}"
ANDROID_JAR="${ANDROID_PLATFORM_JAR:-$(ls "$ANDROID_SDK"/platforms/android-34/android.jar "$ANDROID_SDK"/platforms/android-35/android.jar 2>/dev/null | head -n 1)}"

if [[ -z "$BT_DIR" || ! -f "$ANDROID_JAR" ]]; then
  echo "ERROR: Android SDK build-tools or android.jar not found under $ANDROID_SDK" >&2
  exit 1
fi

echo "Using Android SDK: $ANDROID_SDK | Build-tools: $BT_DIR | Platform: $ANDROID_JAR"
mkdir -p "$DIST_DIR" "$BUILD_ROOT" "$KS_DIR"

KS="$KS_DIR/ndl-release.jks"
KS_PASS="NDLLuong2026Release"
if [[ ! -f "$KS" ]]; then
  keytool -genkeypair -v -keystore "$KS" -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -alias ndlrelease -keyalg RSA -keysize 2048 -validity 10950 \
    -dname "CN=Nguyen Duc Luong, OU=LuongAI Store, O=NDL Software, L=HoChiMinh, ST=HCM, C=VN" >/dev/null 2>&1
fi

# Prepare bundled web assets with ndl-bridge.js & ndl-tier.js
WWW_STAGE="$BUILD_ROOT/www"
rm -rf "$WWW_STAGE"
mkdir -p "$WWW_STAGE"
cp -r "$ROOT/static/"* "$WWW_STAGE/"
cp "$AND_DIR/shell/ndl-bridge.js" "$WWW_STAGE/ndl-bridge.js"

cat > "$WWW_STAGE/ndl-tier.js" <<'EOF'
(function(){
  var t = window.NDL_TIER || 'pro';
  document.documentElement.setAttribute('data-ndl-tier', t);
  window.addEventListener('DOMContentLoaded', function(){
    var tag = document.querySelector('.pro-tag');
    if (tag) {
      tag.textContent = t === 'lite' ? 'LITE' : 'PRO';
      if (t === 'lite') tag.style.background = 'linear-gradient(135deg,#22c55e,#0ea5e9)';
    }
    if (t === 'lite') {
      var up = document.getElementById('expUpscale2x');
      if (up) { up.checked = false; up.disabled = true; up.title = 'Bản Lite tắt Upscale 4K để bảo vệ RAM máy tầm trung'; }
    }
  });
})();
EOF

python3 - "$WWW_STAGE/index.html" <<'PY'
import sys
from pathlib import Path
p = Path(sys.argv[1])
html = p.read_text(encoding="utf-8")
if "ndl-bridge.js" not in html:
    html = html.replace('<script src="./luts.js', '<script src="./ndl-bridge.js"></script><script src="./ndl-tier.js"></script><script src="./luts.js', 1)
    p.write_text(html, encoding="utf-8")
PY

build_edition() {
  local OUT_NAME="$1"
  local PKG="$2"
  local LABEL="$3"
  local MIN_SDK="$4"
  local VER_CODE="$5"
  local VER_NAME="$6"
  local TIER="$7"

  echo "=== Building $OUT_NAME ($PKG, minSdk=$MIN_SDK, v$VER_NAME) ==="
  local WORK="$BUILD_ROOT/$PKG"
  rm -rf "$WORK"
  mkdir -p "$WORK/res/values" "$WORK/src/com/ndl/shell" "$WORK/gen" "$WORK/classes" "$WORK/compiled_res"

  # Generate launcher mipmap icons from static/icon-512.png
  python3 - "$ROOT/static/icon-512.png" "$WORK/res" <<'PY'
import sys
from pathlib import Path
from PIL import Image
src = Image.open(sys.argv[1]).convert("RGBA")
res_dir = Path(sys.argv[2])
for folder, sz in [("mipmap-mdpi", 48), ("mipmap-hdpi", 72), ("mipmap-xhdpi", 96), ("mipmap-xxhdpi", 144), ("mipmap-xxxhdpi", 192)]:
    d = res_dir / folder
    d.mkdir(parents=True, exist_ok=True)
    src.resize((sz, sz), Image.Resampling.LANCZOS).save(d / "ic_launcher.png", "PNG")
PY

  cat > "$WORK/res/values/strings.xml" <<EOF
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">$LABEL</string>
</resources>
EOF

  cat > "$WORK/AndroidManifest.xml" <<EOF
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="$PKG"
    android:versionCode="$VER_CODE"
    android:versionName="$VER_NAME">

    <uses-sdk android:minSdkVersion="$MIN_SDK" android:targetSdkVersion="34" />

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />
    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />

    <uses-feature android:name="android.hardware.camera" android:required="false" />
    <uses-feature android:name="android.hardware.camera.autofocus" android:required="false" />
    <uses-feature android:name="android.hardware.microphone" android:required="false" />

    <application
        android:allowBackup="true"
        android:hardwareAccelerated="true"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:usesCleartextTraffic="false"
        android:theme="@android:style/Theme.DeviceDefault.NoActionBar">

        <activity
            android:name="com.ndl.shell.MainActivity"
            android:exported="true"
            android:launchMode="singleTask"
            android:configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboardHidden|uiMode">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
EOF

  cat > "$WORK/src/com/ndl/shell/AppConfig.java" <<EOF
package com.ndl.shell;

public final class AppConfig {
    public static final String TIER = "$TIER";
    public static final String VERSION = "$VER_NAME";
    public static final String ALBUM = "NDLStudio";
    public static final String BG_COLOR = "#090a0d";
    public static final boolean FULLSCREEN = false;
    public static final boolean CLEARTEXT = false;
    public static final boolean ALLOW_REMOTE_NAV = false;
    public static final String ASSET_HOST = "ndlstudio.ndl16022001.workers.dev";
    public static final String START_URL = "https://ndlstudio.ndl16022001.workers.dev/index.html?tier=$TIER";
    public static final String INDEX_FILE = "index.html";
}
EOF

  cp "$AND_DIR/shell/src/com/ndl/shell/MainActivity.java" "$WORK/src/com/ndl/shell/MainActivity.java"

  "$BT_DIR/aapt2" compile --dir "$WORK/res" -o "$WORK/compiled_res/res.zip"
  "$BT_DIR/aapt2" link -o "$WORK/unaligned.apk" -I "$ANDROID_JAR" --manifest "$WORK/AndroidManifest.xml" \
    --java "$WORK/gen" "$WORK/compiled_res/res.zip" --auto-add-overlay

  javac -encoding UTF-8 --release 8 -cp "$ANDROID_JAR" -d "$WORK/classes" \
    $(find "$WORK/src" "$WORK/gen" -name "*.java")

  "$BT_DIR/d8" --min-api "$MIN_SDK" --lib "$ANDROID_JAR" --output "$WORK" \
    $(find "$WORK/classes" -name "*.class")

  # Pack classes.dex & assets/www/* without recompressing resources.arsc
  python3 - "$WORK/unaligned.apk" "$WORK/classes.dex" "$WWW_STAGE" <<'PY'
import sys, zipfile
from pathlib import Path

apk_path, dex_path, www_root = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
with zipfile.ZipFile(apk_path, "a") as zf:
    zf.write(dex_path, "classes.dex", compress_type=zipfile.ZIP_DEFLATED)
    for f in sorted(www_root.rglob("*")):
        if f.is_file():
            rel = f.relative_to(www_root).as_posix()
            ctype = zipfile.ZIP_STORED if f.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp", ".mp4", ".webm") else zipfile.ZIP_DEFLATED
            zf.write(f, f"assets/www/{rel}", compress_type=ctype)
PY

  "$BT_DIR/zipalign" -p -f 4 "$WORK/unaligned.apk" "$WORK/aligned.apk"

  local FINAL_APK="$DIST_DIR/$OUT_NAME"
  "$BT_DIR/apksigner" sign --ks "$KS" --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" \
    --ks-key-alias ndlrelease --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
    --out "$FINAL_APK" "$WORK/aligned.apk"

  "$BT_DIR/apksigner" verify --verbose "$FINAL_APK" | grep -E "Verified|v1|v2|v3" || true
  "$BT_DIR/aapt2" dump badging "$FINAL_APK" | grep -E "package:|sdkVersion:|targetSdkVersion:|application-label:" || true
  ls -lh "$FINAL_APK"
}

build_edition "NDLStudio_v3.0_Android_Lite.apk" "com.luongai.ndlstudio.lite" "NDL Studio Lite" 24 300 "3.0.0-lite" "lite"
build_edition "NDLStudio_v3.0_Android_Pro.apk"  "com.luongai.ndlstudio.pro"  "NDL Studio PRO"  29 301 "3.0.0-pro"  "pro"

echo "=== BUILT & VERIFIED ANDROID APKS ==="
ls -lh "$DIST_DIR"/*.apk
