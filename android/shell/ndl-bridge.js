/* NDL Android bridge — routes <a download> / blob saves to Gallery/Downloads + Native Voice & TTS helpers. (c) 2026 Nguyễn Đức Lương */
(function () {
  var B = window.NDLBridge;
  window.NDL_NATIVE = Boolean(B);
  window.NDL_TIER = (B && B.getTier && B.getTier()) || (new URLSearchParams(location.search).get("tier")) || "pro";

  var _voiceWaiter = null;
  window.__ndlVoiceCallback = function (err, text) {
    var fn = _voiceWaiter;
    _voiceWaiter = null;
    if (fn) fn(err, text || "");
  };

  window.NDLListenVoice = function (lang, prompt) {
    return new Promise(function (resolve, reject) {
      if (B && B.startVoiceInput) {
        _voiceWaiter = function (err, txt) {
          if (err && err !== "cancelled") reject(new Error(err));
          else resolve(txt || "");
        };
        B.startVoiceInput(lang || "vi-VN", prompt || "Đang nghe...");
        return;
      }
      var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { reject(new Error("Thiết bị chưa hỗ trợ nhận diện giọng nói.")); return; }
      var sr = new SR();
      sr.lang = lang || "vi-VN";
      sr.interimResults = false;
      sr.continuous = false;
      var out = "";
      sr.onresult = function (ev) {
        for (var i = 0; i < ev.results.length; i++) out += ev.results[i][0].transcript;
      };
      sr.onerror = function (ev) { reject(new Error(ev.error || "mic_error")); };
      sr.onend = function () { resolve(out.trim()); };
      sr.start();
    });
  };

  window.NDLSpeakText = function (text, lang, rate) {
    var clean = String(text || "").replace(/[*#_`~>]+/g, " ").replace(/\s+/g, " ").trim();
    if (!clean) return;
    if (B && B.speak) {
      B.speak(clean, lang || "vi-VN", Number(rate || 1.05));
      return;
    }
    if (window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
        var u = new SpeechSynthesisUtterance(clean);
        u.lang = lang || "vi-VN";
        u.rate = Number(rate || 1.05);
        window.speechSynthesis.speak(u);
      } catch (e) {}
    }
  };

  window.NDLStopSpeak = function () {
    if (B && B.stopSpeak) { B.stopSpeak(); return; }
    if (window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) {} }
  };

  if (!B) return;

  function abToB64(u8) {
    var s = "", CH = 0x8000;
    for (var i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return btoa(s);
  }

  window.NDLSaveBlob = function (blob, filename, silent) {
    return new Promise(function (resolve, reject) {
      var mime = blob.type || (/\.png$/i.test(filename) ? "image/png" : /\.jpe?g$/i.test(filename) ? "image/jpeg" : /\.(mp4|m4v)$/i.test(filename) ? "video/mp4" : /\.webm$/i.test(filename) ? "video/webm" : "application/octet-stream");
      var id = B.saveBegin(filename || ("NDL_" + Date.now()), mime);
      if (!id) { reject(new Error("Chưa có quyền lưu tệp, hãy thử lại.")); return; }
      blob.arrayBuffer().then(function (buf) {
        var u8 = new Uint8Array(buf), CHUNK = 384 * 1024, off = 0;
        function next() {
          if (off >= u8.length) { B.saveEnd(id, !silent); resolve(true); return; }
          var part = u8.subarray(off, Math.min(u8.length, off + CHUNK));
          off += CHUNK;
          if (!B.saveChunk(id, abToB64(part))) { reject(new Error("Lỗi ghi tệp")); return; }
          setTimeout(next, 0);
        }
        next();
      }).catch(reject);
    });
  };

  function handleAnchor(a) {
    var href = a.getAttribute("href") || "";
    if (!a.hasAttribute("download") || !/^(blob:|data:)/.test(href)) return false;
    var name = a.getAttribute("download") || ("NDL_" + Date.now());
    fetch(href).then(function (r) { return r.blob(); })
      .then(function (b) { return window.NDLSaveBlob(b, name); })
      .catch(function (e) { B.toast("Không lưu được: " + e.message); });
    return true;
  }

  var origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (handleAnchor(this)) return;
    return origClick.apply(this, arguments);
  };
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a[download]") : null;
    if (a && handleAnchor(a)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
})();
