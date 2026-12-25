import SwiftUI
import UIKit

@main
struct NDLStudioApp: App {
    var body: some Scene {
        WindowGroup {
            NDLStudioRootView()
                .ignoresSafeArea()
                .background(Color(red: 0.035, green: 0.039, blue: 0.051))
                .preferredColorScheme(.dark)
        }
    }
}

struct NDLStudioRootView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> NDLStudioWebViewController {
        NDLStudioWebViewController()
    }

    func updateUIViewController(_ uiViewController: NDLStudioWebViewController, context: Context) {}
}
