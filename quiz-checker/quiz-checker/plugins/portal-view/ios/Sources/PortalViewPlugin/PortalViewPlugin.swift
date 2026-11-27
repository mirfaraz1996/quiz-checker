import Capacitor
import Foundation
import UIKit
import WebKit

/// A second web view that shows the university's own SAP page. The teacher signs
/// in on it directly. While it is behind the app, the app reads it and presses
/// its controls through `run`. Nothing about the sign-in is read or stored, and
/// the session is forgotten when the app closes.
@objc(PortalViewPlugin)
public class PortalViewPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PortalViewPlugin"
    public let jsName = "PortalView"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "openPage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "run", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hide", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signOut", returnType: CAPPluginReturnPromise)
    ]

    private var portal: PortalScreen?
    private var waiting: CAPPluginCall?

    /// Input: `url` (https) and optional `fresh` to load it again.
    @objc func openPage(_ call: CAPPluginCall) {
        guard let text = call.getString("url"), let url = URL(string: text),
              url.scheme?.lowercased() == "https", url.host != nil else {
            call.reject("The address must start with https://")
            return
        }
        let fresh = call.getBool("fresh") ?? false
        DispatchQueue.main.async {
            guard let controller = self.bridge?.viewController, let window = controller.view.window else {
                call.reject("The app window is not ready.")
                return
            }
            let screen = self.portal ?? PortalScreen(frame: window.bounds)
            self.portal = screen
            screen.attach(to: window, controller: controller)
            screen.onButton = { [weak self] name in self?.finish(name) }
            screen.visit(url, fresh: fresh)
            call.resolve()
        }
    }

    /// Runs the app's script in the page. Output: `result`, or `away` when the
    /// page is on another site, or `failed` with the reason.
    @objc func run(_ call: CAPPluginCall) {
        guard let script = call.getString("script") else {
            call.reject("Nothing to run.")
            return
        }
        DispatchQueue.main.async {
            guard let screen = self.portal else {
                call.resolve(["failed": "The SAP page is not open."])
                return
            }
            screen.run(script) { reply in call.resolve(reply) }
        }
    }

    /// Brings the page to the front under a bar with a title, a hint and up to two
    /// buttons. Resolves with `button`: "primary", "secondary" or "closed".
    @objc func show(_ call: CAPPluginCall) {
        let title = call.getString("title") ?? ""
        let hint = call.getString("hint") ?? ""
        let primary = call.getString("primary")
        let secondary = call.getString("secondary") ?? "Close"
        DispatchQueue.main.async {
            guard let screen = self.portal else {
                call.reject("The SAP page is not open.")
                return
            }
            self.finish("closed")
            self.waiting = call
            screen.show(title: title, hint: hint, primary: primary, secondary: secondary)
        }
    }

    @objc func hide(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.finish("closed")
            call.resolve()
        }
    }

    @objc func signOut(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.finish("closed")
            self.portal?.close()
            self.portal = nil
            call.resolve()
        }
    }

    /// Puts the page behind the app again and answers the open `show` call.
    private func finish(_ button: String) {
        let call = waiting
        waiting = nil
        DispatchQueue.main.async {
            if self.waiting == nil { self.portal?.hideBehindApp() }
        }
        call?.resolve(["button": button])
    }
}

/// The page and the bar above it. It stays in the window all the time, because a
/// web view that is not in a window stops working properly.
final class PortalScreen: UIView, WKNavigationDelegate, WKUIDelegate {
    var onButton: ((String) -> Void)?

    private let titleLabel = UILabel()
    private let hintLabel = UILabel()
    private let primaryButton = UIButton(type: .system)
    private let secondaryButton = UIButton(type: .system)
    private let holder = UIView()
    private var page: WKWebView?
    private let store = WKWebsiteDataStore.nonPersistent()
    private var address: URL?
    private var failure = ""
    private var hint = ""
    private var inFront = false
    private weak var controller: UIViewController?

    override init(frame: CGRect) {
        super.init(frame: frame)
        build()
    }

    required init?(coder: NSCoder) {
        return nil
    }

    private func build() {
        backgroundColor = .systemBackground
        autoresizingMask = [.flexibleWidth, .flexibleHeight]

        titleLabel.font = .systemFont(ofSize: 17, weight: .semibold)
        titleLabel.textColor = .label
        titleLabel.textAlignment = .center
        titleLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        hintLabel.font = .systemFont(ofSize: 13)
        hintLabel.textColor = .secondaryLabel
        hintLabel.textAlignment = .center
        hintLabel.numberOfLines = 3
        primaryButton.titleLabel?.font = .systemFont(ofSize: 17, weight: .semibold)
        secondaryButton.titleLabel?.font = .systemFont(ofSize: 17)
        primaryButton.addTarget(self, action: #selector(primaryTapped), for: .touchUpInside)
        secondaryButton.addTarget(self, action: #selector(secondaryTapped), for: .touchUpInside)
        holder.clipsToBounds = true

        for view in [titleLabel, hintLabel, primaryButton, secondaryButton, holder] as [UIView] {
            view.translatesAutoresizingMaskIntoConstraints = false
            addSubview(view)
        }

        let safe = safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            secondaryButton.topAnchor.constraint(equalTo: safe.topAnchor, constant: 4),
            secondaryButton.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 14),
            secondaryButton.heightAnchor.constraint(equalToConstant: 40),
            primaryButton.centerYAnchor.constraint(equalTo: secondaryButton.centerYAnchor),
            primaryButton.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -14),
            primaryButton.heightAnchor.constraint(equalToConstant: 40),
            titleLabel.centerYAnchor.constraint(equalTo: secondaryButton.centerYAnchor),
            titleLabel.centerXAnchor.constraint(equalTo: safe.centerXAnchor),
            titleLabel.leadingAnchor.constraint(greaterThanOrEqualTo: secondaryButton.trailingAnchor, constant: 8),
            titleLabel.trailingAnchor.constraint(lessThanOrEqualTo: primaryButton.leadingAnchor, constant: -8),
            hintLabel.topAnchor.constraint(equalTo: secondaryButton.bottomAnchor, constant: 2),
            hintLabel.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 16),
            hintLabel.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -16),
            holder.topAnchor.constraint(equalTo: hintLabel.bottomAnchor, constant: 8),
            holder.leadingAnchor.constraint(equalTo: leadingAnchor),
            holder.trailingAnchor.constraint(equalTo: trailingAnchor),
            holder.bottomAnchor.constraint(equalTo: safe.bottomAnchor)
        ])
    }

    func attach(to window: UIWindow, controller: UIViewController) {
        self.controller = controller
        if superview !== window {
            frame = window.bounds
            window.insertSubview(self, at: 0)
            hideBehindApp()
        }
        layoutIfNeeded()
    }

    /// The view directly in the window that holds the app's own screen.
    private func appView() -> UIView? {
        var view: UIView? = controller?.view
        while let current = view, current.superview !== window {
            view = current.superview
        }
        return view
    }

    func show(title: String, hint: String, primary: String?, secondary: String) {
        self.hint = hint
        titleLabel.text = title
        hintLabel.text = failure.isEmpty ? hint : failure
        primaryButton.setTitle(primary, for: .normal)
        primaryButton.isHidden = primary == nil
        secondaryButton.setTitle(secondary, for: .normal)
        inFront = true
        alpha = 1
        isUserInteractionEnabled = true
        accessibilityElementsHidden = false
        // Just above the app, and still below any alert shown later.
        if let app = appView(), let parent = window {
            parent.insertSubview(self, aboveSubview: app)
        }
    }

    func hideBehindApp() {
        inFront = false
        endEditing(true)
        // Nearly invisible as well, in case the system reorders the window's views.
        alpha = 0.011
        isUserInteractionEnabled = false
        accessibilityElementsHidden = true
        window?.sendSubviewToBack(self)
    }

    func visit(_ url: URL, fresh: Bool) {
        if !fresh, page != nil, address == url, failure.isEmpty { return }
        address = url
        load()
    }

    /// Always a new web view: loading the same address again in the old one may
    /// only jump within the page. The sign-in is kept, because the store is.
    private func load() {
        guard let url = address else { return }
        discardPage()
        failure = ""
        if inFront { hintLabel.text = hint }

        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = store
        // SAP's screens are made for desktop browsers.
        configuration.applicationNameForUserAgent = "Version/15.6 Safari/605.1.15"
        configuration.defaultWebpagePreferences.preferredContentMode = .desktop

        let view = WKWebView(frame: holder.bounds, configuration: configuration)
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.navigationDelegate = self
        view.uiDelegate = self
        holder.addSubview(view)
        page = view
        view.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 60))
    }

    private func discardPage() {
        page?.navigationDelegate = nil
        page?.uiDelegate = nil
        page?.stopLoading()
        page?.removeFromSuperview()
        page = nil
    }

    func close() {
        discardPage()
        removeFromSuperview()
    }

    func run(_ script: String, reply: @escaping ([String: Any]) -> Void) {
        guard let view = page else {
            reply(["failed": "The SAP page is not open."])
            return
        }
        guard failure.isEmpty, let url = view.url else {
            reply(["failed": failure])
            return
        }
        // The script only ever runs on the site the teacher entered.
        guard url.scheme?.lowercased() == "https",
              url.host?.lowercased() == address?.host?.lowercased() else {
            reply(["away": true])
            return
        }
        view.evaluateJavaScript(script) { value, error in
            if let text = value as? String {
                reply(["result": text])
            } else {
                reply(["failed": error?.localizedDescription ?? ""])
            }
        }
    }

    @objc private func primaryTapped() {
        onButton?("primary")
    }

    @objc private func secondaryTapped() {
        onButton?("secondary")
    }

    private func fail(_ message: String) {
        failure = message
        if inFront { hintLabel.text = message }
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        failure = ""
        if inFront { hintLabel.text = hint }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        report(error)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                 withError error: Error) {
        report(error)
    }

    private func report(_ error: Error) {
        // A page that moves on before it has finished loading is not a failure.
        if (error as NSError).code == NSURLErrorCancelled { return }
        fail("The page did not load. \(error.localizedDescription)")
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        fail("The iPhone closed the SAP page to free memory. Close this and open it again.")
    }

    /// Links that would open a new window open here instead.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if navigationAction.targetFrame == nil, navigationAction.request.url?.scheme?.lowercased() == "https" {
            webView.load(navigationAction.request)
        }
        return nil
    }

    /// Some SAP servers ask for the user name and password in a system box.
    /// Certificates are left to iOS to check.
    func webView(_ webView: WKWebView, didReceive challenge: URLAuthenticationChallenge, completionHandler: @escaping @MainActor (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        let space = challenge.protectionSpace
        let method = space.authenticationMethod
        guard method == NSURLAuthenticationMethodHTTPBasic || method == NSURLAuthenticationMethodHTTPDigest,
              space.host.lowercased() == address?.host?.lowercased(),
              challenge.previousFailureCount < 3,
              let presenter = controller, presenter.presentedViewController == nil else {
            completionHandler(.performDefaultHandling, nil)
            return
        }
        let alert = UIAlertController(title: "Sign in", message: space.host, preferredStyle: .alert)
        alert.addTextField { field in
            field.placeholder = "User name"
            field.autocapitalizationType = .none
            field.autocorrectionType = .no
            field.textContentType = .username
        }
        alert.addTextField { field in
            field.placeholder = "Password"
            field.isSecureTextEntry = true
            field.textContentType = .password
        }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in
            completionHandler(.cancelAuthenticationChallenge, nil)
        })
        alert.addAction(UIAlertAction(title: "Sign in", style: .default) { [weak alert] _ in
            let user = alert?.textFields?.first?.text ?? ""
            let password = alert?.textFields?.last?.text ?? ""
            completionHandler(.useCredential, URLCredential(user: user, password: password, persistence: .forSession))
        })
        presenter.present(alert, animated: true)
    }
}
