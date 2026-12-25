import Photos
import UIKit
import WebKit

/// Offline WKURLSchemeHandler serving bundled `www/` assets under `ndlstudio://app/...`
final class NDLLocalSchemeHandler: NSObject, WKURLSchemeHandler {
    static let shared = NDLLocalSchemeHandler()
    private let wwwRoot: URL

    private override init() {
        if let url = Bundle.main.url(forResource: "www", withExtension: nil) {
            self.wwwRoot = url
        } else {
            self.wwwRoot = Bundle.main.bundleURL
        }
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let reqUrl = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(NSError(domain: "NDLStudio", code: 400))
            return
        }
        var relPath = reqUrl.path
        if relPath.isEmpty || relPath == "/" { relPath = "/index.html" }
        let cleanRel = relPath.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let fileUrl = wwwRoot.appendingPathComponent(cleanRel)
        guard let data = try? Data(contentsOf: fileUrl) else {
            send(urlSchemeTask, url: reqUrl, status: 404, mime: "text/plain; charset=utf-8", data: Data("Not Found".utf8))
            return
        }
        send(urlSchemeTask, url: reqUrl, status: 200, mime: Self.mimeType(for: cleanRel), data: data)
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}

    private func send(_ task: WKURLSchemeTask, url: URL, status: Int, mime: String, data: Data) {
        let headers: [String: String] = [
            "Content-Type": mime,
            "Content-Length": "\(data.count)",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-cache"
        ]
        if let resp = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) {
            task.didReceive(resp)
            if !data.isEmpty { task.didReceive(data) }
            task.didFinish()
        }
    }

    private static func mimeType(for path: String) -> String {
        let lower = path.lowercased()
        if lower.hasSuffix(".html") { return "text/html; charset=utf-8" }
        if lower.hasSuffix(".js") { return "application/javascript; charset=utf-8" }
        if lower.hasSuffix(".css") { return "text/css; charset=utf-8" }
        if lower.hasSuffix(".json") { return "application/json; charset=utf-8" }
        if lower.hasSuffix(".svg") { return "image/svg+xml" }
        if lower.hasSuffix(".png") { return "image/png" }
        if lower.hasSuffix(".jpg") || lower.hasSuffix(".jpeg") { return "image/jpeg" }
        if lower.hasSuffix(".webp") { return "image/webp" }
        return "application/octet-stream"
    }
}

/// Native iOS WebView host with chunked Photos Library & Files saving bridge for NDL Studio PRO
final class NDLStudioWebViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    private var webView: WKWebView!
    private var pendingFiles: [String: (url: URL, handle: FileHandle, filename: String, mime: String)] = [:]

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.035, green: 0.039, blue: 0.051, alpha: 1)

        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.setURLSchemeHandler(NDLLocalSchemeHandler.shared, forURLScheme: "ndlstudio")

        let ucc = WKUserContentController()
        ucc.add(self, name: "ndlStudio")
        let bridgeScript = WKUserScript(source: Self.iosBridgeJS, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        ucc.addUserScript(bridgeScript)
        config.userContentController = ucc

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.isOpaque = false
        webView.backgroundColor = view.backgroundColor
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.navigationDelegate = self
        webView.uiDelegate = self
        view.addSubview(webView)

        if let startUrl = URL(string: "ndlstudio://app/index.html") {
            webView.load(URLRequest(url: startUrl))
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "ndlStudio",
              let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }

        let reqId = body["reqId"] as? String ?? ""

        switch action {
        case "saveBegin":
            let saveId = body["saveId"] as? String ?? UUID().uuidString
            let rawName = body["filename"] as? String ?? "NDLStudio_\(Int(Date().timeIntervalSince1970)).jpg"
            let safeName = rawName.replacingOccurrences(of: "[^A-Za-z0-9._-]", with: "_", options: .regularExpression)
            let mime = body["mime"] as? String ?? "application/octet-stream"
            let tmpDir = FileManager.default.temporaryDirectory.appendingPathComponent("ndlstudio_exports", isDirectory: true)
            try? FileManager.default.createDirectory(at: tmpDir, withIntermediateDirectories: true)
            let fileUrl = tmpDir.appendingPathComponent("\(Int(Date().timeIntervalSince1970 * 1000))_\(safeName)")
            FileManager.default.createFile(atPath: fileUrl.path, contents: nil)
            if let fh = try? FileHandle(forWritingTo: fileUrl) {
                pendingFiles[saveId] = (fileUrl, fh, safeName, mime)
                replyJS(reqId: reqId, ok: true, message: "ready")
            } else {
                replyJS(reqId: reqId, ok: false, message: "Không tạo được tệp tạm trên iPhone.")
            }

        case "saveChunk":
            guard let saveId = body["saveId"] as? String,
                  let b64 = body["data"] as? String,
                  let entry = pendingFiles[saveId],
                  let chunk = Data(base64Encoded: b64) else {
                replyJS(reqId: reqId, ok: false, message: "Lỗi ghi dữ liệu chunk.")
                return
            }
            entry.handle.write(chunk)
            replyJS(reqId: reqId, ok: true, message: "ok")

        case "saveEnd":
            guard let saveId = body["saveId"] as? String,
                  let entry = pendingFiles.removeValue(forKey: saveId) else {
                replyJS(reqId: reqId, ok: false, message: "Không tìm thấy tệp lưu.")
                return
            }
            try? entry.handle.close()
            let lower = entry.filename.lowercased()
            let isImage = lower.hasSuffix(".jpg") || lower.hasSuffix(".jpeg") || lower.hasSuffix(".png") || lower.hasSuffix(".webp") || entry.mime.hasPrefix("image/")
            let isNativeVideo = lower.hasSuffix(".mp4") || lower.hasSuffix(".mov") || lower.hasSuffix(".m4v")

            if isImage {
                saveImageToPhotos(fileUrl: entry.url, reqId: reqId)
            } else if isNativeVideo {
                saveVideoToPhotos(fileUrl: entry.url, reqId: reqId)
            } else {
                presentShareSheet(fileUrl: entry.url, reqId: reqId)
            }

        default:
            break
        }
    }

    private func saveImageToPhotos(fileUrl: URL, reqId: String) {
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { [weak self] status in
            guard status == .authorized || status == .limited else {
                DispatchQueue.main.async {
                    self?.presentShareSheet(fileUrl: fileUrl, reqId: reqId)
                }
                return
            }
            PHPhotoLibrary.shared().performChanges({
                PHAssetChangeRequest.creationRequestForAssetFromImage(atFileURL: fileUrl)
            }) { success, error in
                DispatchQueue.main.async {
                    if success {
                        try? FileManager.default.removeItem(at: fileUrl)
                        self?.replyJS(reqId: reqId, ok: true, message: "Đã lưu ảnh vào Thư viện Ảnh iPhone!")
                    } else {
                        self?.presentShareSheet(fileUrl: fileUrl, reqId: reqId)
                    }
                }
            }
        }
    }

    private func saveVideoToPhotos(fileUrl: URL, reqId: String) {
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { [weak self] status in
            guard status == .authorized || status == .limited else {
                DispatchQueue.main.async {
                    self?.presentShareSheet(fileUrl: fileUrl, reqId: reqId)
                }
                return
            }
            PHPhotoLibrary.shared().performChanges({
                PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: fileUrl)
            }) { success, _ in
                DispatchQueue.main.async {
                    if success {
                        try? FileManager.default.removeItem(at: fileUrl)
                        self?.replyJS(reqId: reqId, ok: true, message: "Đã lưu video vào Thư viện Ảnh iPhone!")
                    } else {
                        self?.presentShareSheet(fileUrl: fileUrl, reqId: reqId)
                    }
                }
            }
        }
    }

    private func presentShareSheet(fileUrl: URL, reqId: String) {
        let ac = UIActivityViewController(activityItems: [fileUrl], applicationActivities: nil)
        if let pop = ac.popoverPresentationController {
            pop.sourceView = view
            pop.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.maxY - 80, width: 1, height: 1)
        }
        ac.completionWithItemsHandler = { [weak self] _, _, _, _ in
            self?.replyJS(reqId: reqId, ok: true, message: "Đã mở hộp thoại lưu tệp iOS.")
        }
        present(ac, animated: true)
    }

    private func replyJS(reqId: String, ok: Bool, message: String) {
        guard !reqId.isEmpty else { return }
        let safeMsg = message.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
        let js = "window.__NDL_IOS_REPLY && window.__NDL_IOS_REPLY(\"\(reqId)\", \(ok ? "true" : "false"), \"\(safeMsg)\");"
        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    // Auto-grant camera & microphone permissions inside bundled app origin (iOS 15+)
    @available(iOS 15.0, *)
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.grant)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = navigationAction.request.url,
           let scheme = url.scheme?.lowercased(),
           (scheme == "http" || scheme == "https"),
           navigationAction.targetFrame == nil {
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url {
            UIApplication.shared.open(url)
        }
        return nil
    }

    private static let iosBridgeJS = """
    (function(){
      window.NDL_NATIVE = true;
      window.NDL_PLATFORM = 'ios';
      window.NDL_TIER = 'pro';
      window.NDL_SAVE_LABEL = 'Thư viện Ảnh / Tệp iPhone';
      var seq = 0, waiters = {};
      window.__NDL_IOS_REPLY = function(reqId, ok, msg){
        var w = waiters[reqId];
        if (!w) return;
        delete waiters[reqId];
        if (ok) w.resolve(msg || true);
        else w.reject(new Error(msg || 'Lỗi lưu tệp iOS'));
      };
      function postMsg(payload){
        return new Promise(function(resolve, reject){
          var reqId = 'ios_' + (++seq);
          waiters[reqId] = { resolve: resolve, reject: reject };
          payload.reqId = reqId;
          try {
            window.webkit.messageHandlers.ndlStudio.postMessage(payload);
          } catch (e) {
            delete waiters[reqId];
            reject(e);
          }
        });
      }
      function abToB64(u8){
        var s = '', CH = 0x8000;
        for (var i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
        return btoa(s);
      }
      window.NDLSaveBlob = async function(blob, filename){
        var name = filename || ('NDLStudio_' + Date.now() + '.jpg');
        var mime = blob.type || (/\\.png$/i.test(name) ? 'image/png' : /\\.jpe?g$/i.test(name) ? 'image/jpeg' : /\\.mp4$/i.test(name) ? 'video/mp4' : 'application/octet-stream');
        var saveId = 's_' + Date.now() + '_' + (++seq);
        await postMsg({ action: 'saveBegin', saveId: saveId, filename: name, mime: mime });
        var buf = await blob.arrayBuffer();
        var u8 = new Uint8Array(buf);
        var CHUNK = 512 * 1024;
        for (var off = 0; off < u8.length; off += CHUNK) {
          var part = u8.subarray(off, Math.min(u8.length, off + CHUNK));
          await postMsg({ action: 'saveChunk', saveId: saveId, data: abToB64(part) });
        }
        return await postMsg({ action: 'saveEnd', saveId: saveId });
      };
    })();
    """
}
