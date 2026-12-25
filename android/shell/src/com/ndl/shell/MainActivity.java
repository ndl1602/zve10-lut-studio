package com.ndl.shell;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.speech.RecognizerIntent;
import android.speech.tts.TextToSpeech;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * NDL Android Shell — Production WebView host with bundled offline assets, LAN/4G PC remote routing,
 * native Android Speech-to-Text & TextToSpeech, DownloadManager, camera/mic permission bridge,
 * file chooser and Gallery/Downloads JS bridge.
 * (c) 2026 Nguyễn Đức Lương
 */
public class MainActivity extends Activity {
    private static final int REQ_PERM = 41;
    private static final int REQ_FILE = 42;
    private static final int REQ_VOICE = 43;

    private WebView web;
    private PermissionRequest pendingPermission;
    private ValueCallback<Uri[]> fileCallback;
    private final Map<String, OutputStream> openStreams = new HashMap<>();
    private final Map<String, Uri> openUris = new HashMap<>();
    private final Map<String, File> openFiles = new HashMap<>();
    private int saveSeq = 0;

    private TextToSpeech tts;
    private boolean ttsReady = false;
    private String pendingTtsText = null;
    private String pendingTtsLang = "vi-VN";
    private float pendingTtsRate = 1.05f;
    private long lastBackAt = 0L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        Window w = getWindow();
        w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        w.setStatusBarColor(Color.parseColor(AppConfig.BG_COLOR));
        w.setNavigationBarColor(Color.parseColor(AppConfig.BG_COLOR));
        if (AppConfig.FULLSCREEN) {
            w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor(AppConfig.BG_COLOR));
        setContentView(web);

        try {
            CookieManager cm = CookieManager.getInstance();
            cm.setAcceptCookie(true);
            cm.setAcceptThirdPartyCookies(web, true);
        } catch (Exception ignored) {
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setMixedContentMode(AppConfig.CLEARTEXT
                ? WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                : WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " NDLApp/" + AppConfig.VERSION + " (" + AppConfig.TIER + ")");

        web.addJavascriptInterface(new Bridge(), "NDLBridge");
        web.setWebViewClient(new LocalAssetClient());
        web.setWebChromeClient(new ShellChrome());
        web.setDownloadListener(new NativeDownloadListener());

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            web.loadUrl(AppConfig.START_URL);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (web != null) web.saveState(outState);
    }

    private boolean isOnAssetHost() {
        if (web == null || web.getUrl() == null) return true;
        try {
            Uri u = Uri.parse(web.getUrl());
            return AppConfig.ASSET_HOST.equalsIgnoreCase(u.getHost());
        } catch (Exception e) {
            return true;
        }
    }

    @Override
    public void onBackPressed() {
        if (web != null) {
            web.evaluateJavascript("(window.NDLOnBack && window.NDLOnBack()) ? 1 : 0", value -> {
                if ("1".equals(value)) return;
                if (web.canGoBack()) {
                    web.goBack();
                    return;
                }
                if (AppConfig.ALLOW_REMOTE_NAV && !isOnAssetHost()) {
                    web.loadUrl(AppConfig.START_URL);
                    return;
                }
                long now = System.currentTimeMillis();
                if (now - lastBackAt < 1800L) {
                    MainActivity.super.onBackPressed();
                } else {
                    lastBackAt = now;
                    Toast.makeText(MainActivity.this, "Nhấn quay lại lần nữa để thoát", Toast.LENGTH_SHORT).show();
                }
            });
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        try {
            CookieManager.getInstance().flush();
        } catch (Exception ignored) {
        }
        if (web != null) web.evaluateJavascript("window.NDLOnPause && window.NDLOnPause()", null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.evaluateJavascript("window.NDLOnResume && window.NDLOnResume()", null);
    }

    @Override
    protected void onDestroy() {
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {
            }
            tts = null;
            ttsReady = false;
        }
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    private static boolean isExternalIntentHost(String host) {
        String h = host.toLowerCase(Locale.ROOT);
        return h.equals("zalo.me") || h.endsWith(".zalo.me")
                || h.equals("t.me") || h.equals("telegram.me")
                || h.contains("facebook.com") || h.contains("tiktok.com")
                || h.contains("youtube.com") || h.contains("youtu.be");
    }

    // ---------- Local asset serving + seamless remote PC navigation ----------
    private class LocalAssetClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (!"GET".equalsIgnoreCase(req.getMethod())) return null;
            if (u == null || !AppConfig.ASSET_HOST.equalsIgnoreCase(u.getHost())) return null;
            String path = u.getPath() == null ? "/" : u.getPath();
            if (path.startsWith("/api/")) return null;
            if (path.equals("/") || path.isEmpty()) path = "/" + AppConfig.INDEX_FILE;
            String assetPath = "www" + path;
            try {
                InputStream in = getAssets().open(assetPath);
                String mime = mimeOf(path);
                String enc = (mime.startsWith("text") || path.endsWith(".js") || path.endsWith(".json")) ? "utf-8" : null;
                WebResourceResponse r = new WebResourceResponse(mime, enc, in);
                Map<String, String> h = new HashMap<>();
                h.put("Cache-Control", "no-cache");
                h.put("Access-Control-Allow-Origin", "*");
                r.setResponseHeaders(h);
                return r;
            } catch (Exception e) {
                return null;
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (u == null) return false;
            String host = u.getHost() == null ? "" : u.getHost();
            String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
            if (host.equalsIgnoreCase(AppConfig.ASSET_HOST)) return false;

            if (scheme.equals("mailto") || scheme.equals("tel") || scheme.equals("intent") || scheme.equals("market")) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception ignored) {
                }
                return true;
            }

            if (scheme.equals("http") || scheme.equals("https")) {
                if (AppConfig.ALLOW_REMOTE_NAV && !isExternalIntentHost(host)) {
                    String hl = host.toLowerCase(Locale.ROOT);
                    if (req.isForMainFrame() && (hl.contains("ngrok-free.") || hl.contains("ngrok.io") || hl.contains("ngrok.app"))) {
                        Map<String, String> hdrs = new HashMap<>();
                        hdrs.put("ngrok-skip-browser-warning", "true");
                        view.loadUrl(u.toString(), hdrs);
                        return true;
                    }
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception ignored) {
                }
                return true;
            }
            return false;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
            super.onReceivedError(view, req, err);
            if (req == null || !req.isForMainFrame()) return;
            Uri u = req.getUrl();
            String host = (u != null && u.getHost() != null) ? u.getHost() : "";
            if (!host.equalsIgnoreCase(AppConfig.ASSET_HOST)) {
                Toast.makeText(MainActivity.this, "Không nối được máy tính — đã chuyển về Hub Trợ Lý AG", Toast.LENGTH_LONG).show();
                String sep = AppConfig.START_URL.contains("?") ? "&" : "?";
                view.loadUrl(AppConfig.START_URL + sep + "offline=1");
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            if (!AppConfig.ALLOW_REMOTE_NAV || url == null) return;
            try {
                Uri u = Uri.parse(url);
                if (u.getHost() == null || u.getHost().equalsIgnoreCase(AppConfig.ASSET_HOST)) return;
            } catch (Exception e) {
                return;
            }
            // Inject non-intrusive floating Hub return pill + native blob download & TTS bridge into remote PC UI
            String js = "(function(){"
                    + "if(window.__ndlRemoteInjected)return;window.__ndlRemoteInjected=true;"
                    + "try{if(!localStorage.getItem('ndl_live_quality'))localStorage.setItem('ndl_live_quality',window.NDLBridge&&NDLBridge.getTier()==='lite'?'balanced':'hd');}catch(e){}"
                    + "var b=document.createElement('button');"
                    + "b.id='ndlHubFloatBtn';"
                    + "b.textContent='🏠 Hub AG';"
                    + "b.setAttribute('style','position:fixed;left:10px;bottom:calc(env(safe-area-inset-bottom,0px) + 76px);z-index:99999;background:rgba(15,23,42,0.88);color:#38bdf8;border:1px solid rgba(56,189,248,0.45);border-radius:999px;padding:6px 11px;font:700 11.5px system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,0.5);backdrop-filter:blur(8px);cursor:pointer;');"
                    + "b.onclick=function(){if(window.NDLBridge)NDLBridge.goHub();};"
                    + "if(document.body)document.body.appendChild(b);"
                    + "})();";
            view.evaluateJavascript(js, null);
        }
    }

    private class NativeDownloadListener implements DownloadListener {
        @Override
        public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimetype, long contentLength) {
            if (url == null || url.startsWith("blob:") || url.startsWith("data:")) return;
            try {
                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                String fileName = URLUtil.guessFileName(url, contentDisposition, mimetype);
                String cookie = CookieManager.getInstance().getCookie(url);
                if (cookie != null && !cookie.isEmpty()) req.addRequestHeader("Cookie", cookie);
                if (userAgent != null && !userAgent.isEmpty()) req.addRequestHeader("User-Agent", userAgent);
                req.addRequestHeader("ngrok-skip-browser-warning", "true");
                req.setTitle(fileName);
                req.setDescription("Tải tệp từ " + AppConfig.ALBUM);
                if (mimetype != null && !mimetype.isEmpty()) req.setMimeType(mimetype);
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
                DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                if (dm != null) {
                    dm.enqueue(req);
                    Toast.makeText(MainActivity.this, "Đang tải " + fileName + " vào Tải xuống...", Toast.LENGTH_SHORT).show();
                    return;
                }
            } catch (Exception ignored) {
            }
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (Exception ignored) {
            }
        }
    }

    private static String mimeOf(String p) {
        String l = p.toLowerCase(Locale.ROOT);
        if (l.endsWith(".html") || l.endsWith(".htm")) return "text/html";
        if (l.endsWith(".js") || l.endsWith(".mjs")) return "application/javascript";
        if (l.endsWith(".css")) return "text/css";
        if (l.endsWith(".json") || l.endsWith(".webmanifest")) return "application/json";
        if (l.endsWith(".svg")) return "image/svg+xml";
        if (l.endsWith(".png")) return "image/png";
        if (l.endsWith(".jpg") || l.endsWith(".jpeg")) return "image/jpeg";
        if (l.endsWith(".webp")) return "image/webp";
        if (l.endsWith(".cube")) return "text/plain";
        if (l.endsWith(".wasm")) return "application/wasm";
        if (l.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    // ---------- Permissions + file chooser ----------
    private class ShellChrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(final PermissionRequest request) {
            runOnUiThread(() -> {
                boolean needCam = false, needMic = false;
                for (String r : request.getResources()) {
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) needCam = true;
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) needMic = true;
                }
                boolean camOk = !needCam || checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
                boolean micOk = !needMic || checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
                if (camOk && micOk) {
                    request.grant(request.getResources());
                    return;
                }
                pendingPermission = request;
                ArrayList<String> ask = new ArrayList<>();
                if (!camOk) ask.add(Manifest.permission.CAMERA);
                if (!micOk) ask.add(Manifest.permission.RECORD_AUDIO);
                requestPermissions(ask.toArray(new String[0]), REQ_PERM);
            });
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
            pick.addCategory(Intent.CATEGORY_OPENABLE);
            pick.setType("*/*");
            String[] accept = params.getAcceptTypes();
            ArrayList<String> mimes = new ArrayList<>();
            if (accept != null) {
                for (String a : accept) {
                    for (String part : a.split(",")) {
                        String t = part.trim();
                        if (t.contains("/")) mimes.add(t);
                    }
                }
            }
            boolean hasExt = false;
            if (accept != null) for (String a : accept) if (a.contains(".")) hasExt = true;
            if (!mimes.isEmpty() && !hasExt) pick.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
            if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            try {
                startActivityForResult(Intent.createChooser(pick, "Chọn tệp"), REQ_FILE);
            } catch (Exception e) {
                fileCallback = null;
                return false;
            }
            return true;
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode != REQ_PERM || pendingPermission == null) return;
        boolean all = true;
        for (int r : results) if (r != PackageManager.PERMISSION_GRANTED) all = false;
        if (all) pendingPermission.grant(pendingPermission.getResources());
        else {
            pendingPermission.deny();
            Toast.makeText(this, "Cần cấp quyền Camera/Micro trong Cài đặt để dùng tính năng này", Toast.LENGTH_LONG).show();
        }
        pendingPermission = null;
    }

    private void emitVoiceCallback(String err, String text) {
        if (web == null) return;
        String errJs = err == null ? "null" : JSONObject.quote(err);
        String txtJs = text == null ? "\"\"" : JSONObject.quote(text);
        runOnUiThread(() -> {
            if (web != null) {
                web.evaluateJavascript("window.__ndlVoiceCallback&&window.__ndlVoiceCallback(" + errJs + "," + txtJs + ")", null);
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_VOICE) {
            if (resultCode == RESULT_OK && data != null) {
                ArrayList<String> matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                if (matches != null && !matches.isEmpty() && matches.get(0) != null) {
                    emitVoiceCallback(null, matches.get(0));
                    return;
                }
            }
            emitVoiceCallback("cancelled", "");
            return;
        }
        if (requestCode != REQ_FILE || fileCallback == null) return;
        Uri[] out = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                out = new Uri[n];
                for (int i = 0; i < n; i++) out[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                out = new Uri[]{data.getData()};
            }
        }
        fileCallback.onReceiveValue(out);
        fileCallback = null;
    }

    private void doSpeakInternal(String text, String langTag, float rate) {
        if (tts == null || !ttsReady || text == null || text.trim().isEmpty()) return;
        try {
            Locale loc = Locale.forLanguageTag(langTag == null || langTag.isEmpty() ? "vi-VN" : langTag);
            tts.setLanguage(loc);
            tts.setSpeechRate(Math.max(0.5f, Math.min(2.0f, rate)));
            tts.speak(text.trim(), TextToSpeech.QUEUE_FLUSH, null, "ndl_tts_" + System.currentTimeMillis());
        } catch (Exception ignored) {
        }
    }

    // ---------- JS bridge ----------
    private class Bridge {
        @JavascriptInterface
        public String getTier() {
            return AppConfig.TIER;
        }

        @JavascriptInterface
        public String getVersion() {
            return AppConfig.VERSION;
        }

        @JavascriptInterface
        public void goHub() {
            runOnUiThread(() -> {
                if (web != null) web.loadUrl(AppConfig.START_URL);
            });
        }

        @JavascriptInterface
        public void openRemotePc(String targetUrl) {
            if (targetUrl == null || targetUrl.trim().isEmpty()) return;
            final String clean = targetUrl.trim();
            runOnUiThread(() -> {
                if (web == null) return;
                if (clean.contains("ngrok-free.") || clean.contains("ngrok.io") || clean.contains("ngrok.app")) {
                    Map<String, String> hdrs = new HashMap<>();
                    hdrs.put("ngrok-skip-browser-warning", "true");
                    web.loadUrl(clean, hdrs);
                } else {
                    web.loadUrl(clean);
                }
            });
        }

        @JavascriptInterface
        public void startVoiceInput(String lang, String prompt) {
            final String lg = (lang == null || lang.trim().isEmpty()) ? "vi-VN" : lang.trim();
            final String pr = (prompt == null || prompt.trim().isEmpty()) ? "Hãy nói nội dung của bạn..." : prompt.trim();
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lg);
                    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lg);
                    i.putExtra(RecognizerIntent.EXTRA_PROMPT, pr);
                    i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
                    startActivityForResult(i, REQ_VOICE);
                } catch (Exception e) {
                    emitVoiceCallback("unsupported", "");
                    Toast.makeText(MainActivity.this, "Thiết bị chưa bật dịch vụ nhận diện giọng nói Google", Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface
        public void speak(String text, String lang, float rate) {
            if (text == null || text.trim().isEmpty()) return;
            final String t = text;
            final String l = (lang == null || lang.isEmpty()) ? "vi-VN" : lang;
            final float r = rate <= 0f ? 1.05f : rate;
            runOnUiThread(() -> {
                if (tts == null) {
                    pendingTtsText = t;
                    pendingTtsLang = l;
                    pendingTtsRate = r;
                    tts = new TextToSpeech(MainActivity.this, status -> {
                        if (status == TextToSpeech.SUCCESS) {
                            ttsReady = true;
                            if (pendingTtsText != null) {
                                doSpeakInternal(pendingTtsText, pendingTtsLang, pendingTtsRate);
                                pendingTtsText = null;
                            }
                        }
                    });
                } else if (ttsReady) {
                    doSpeakInternal(t, l, r);
                } else {
                    pendingTtsText = t;
                    pendingTtsLang = l;
                    pendingTtsRate = r;
                }
            });
        }

        @JavascriptInterface
        public void stopSpeak() {
            runOnUiThread(() -> {
                pendingTtsText = null;
                if (tts != null) {
                    try {
                        tts.stop();
                    } catch (Exception ignored) {
                    }
                }
            });
        }

        @JavascriptInterface
        public synchronized String saveBegin(String filename, String mime) {
            String id = "s" + (++saveSeq);
            try {
                String safe = filename == null || filename.isEmpty() ? ("NDL_" + System.currentTimeMillis()) : filename.replaceAll("[\\\\/:*?\"<>|]", "_");
                String m = mime == null || mime.isEmpty() ? "application/octet-stream" : mime;
                boolean isImg = m.startsWith("image/");
                boolean isVid = m.startsWith("video/");
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
                    cv.put(MediaStore.MediaColumns.MIME_TYPE, m);
                    Uri col;
                    if (isImg) {
                        cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/" + AppConfig.ALBUM);
                        col = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                    } else if (isVid) {
                        cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/" + AppConfig.ALBUM);
                        col = MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
                    } else {
                        cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + AppConfig.ALBUM);
                        col = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                    }
                    cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
                    Uri uri = getContentResolver().insert(col, cv);
                    if (uri == null) return "";
                    openUris.put(id, uri);
                    openStreams.put(id, getContentResolver().openOutputStream(uri));
                } else {
                    if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                        runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, 77));
                        return "";
                    }
                    String base = isImg ? Environment.DIRECTORY_PICTURES : isVid ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_DOWNLOADS;
                    File dir = new File(Environment.getExternalStoragePublicDirectory(base), AppConfig.ALBUM);
                    if (!dir.exists()) dir.mkdirs();
                    File f = new File(dir, safe);
                    openFiles.put(id, f);
                    openStreams.put(id, new FileOutputStream(f));
                }
                return id;
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public synchronized boolean saveChunk(String id, String b64) {
            OutputStream os = openStreams.get(id);
            if (os == null) return false;
            try {
                os.write(Base64.decode(b64, Base64.DEFAULT));
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public synchronized boolean saveEnd(String id, boolean showToast) {
            OutputStream os = openStreams.remove(id);
            if (os == null) return false;
            try {
                os.flush();
                os.close();
                Uri uri = openUris.remove(id);
                if (uri != null && Build.VERSION.SDK_INT >= 29) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    getContentResolver().update(uri, cv, null, null);
                }
                File f = openFiles.remove(id);
                if (f != null) {
                    Intent scan = new Intent(Intent.ACTION_MEDIA_SCANNER_SCAN_FILE, Uri.fromFile(f));
                    sendBroadcast(scan);
                }
                if (showToast) runOnUiThread(() -> Toast.makeText(MainActivity.this, "Đã lưu vào máy (" + AppConfig.ALBUM + ")", Toast.LENGTH_SHORT).show());
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void toast(String msg) {
            runOnUiThread(() -> Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show());
        }

        @JavascriptInterface
        public void openUrl(String url) {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) {
                }
            });
        }
    }
}
