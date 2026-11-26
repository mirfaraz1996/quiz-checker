import Capacitor
import Foundation
import UIKit
import Vision
import VisionKit

/// Apple's document camera (auto edge detection and flattening) plus on-device text recognition.
@objc(SheetScannerPlugin)
public class SheetScannerPlugin: CAPPlugin, CAPBridgedPlugin, VNDocumentCameraViewControllerDelegate {
    public let identifier = "SheetScannerPlugin"
    public let jsName = "SheetScanner"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "recognizeText", returnType: CAPPluginReturnPromise)
    ]

    private var scanCall: CAPPluginCall?

    @objc func scan(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard VNDocumentCameraViewController.isSupported else {
                call.reject("The document camera is not available on this device.")
                return
            }
            guard self.scanCall == nil else {
                call.reject("A scan is already open.")
                return
            }
            guard let presenter = self.bridge?.viewController else {
                call.reject("The app window is not ready.")
                return
            }
            self.scanCall = call
            SheetScannerPlugin.removeOldScans()
            let camera = VNDocumentCameraViewController()
            camera.delegate = self
            presenter.present(camera, animated: true)
        }
    }

    public func documentCameraViewController(_ controller: VNDocumentCameraViewController,
                                             didFinishWith scan: VNDocumentCameraScan) {
        let call = scanCall
        scanCall = nil
        controller.dismiss(animated: true)

        DispatchQueue.global(qos: .userInitiated).async {
            var paths: [String] = []
            let batch = UUID().uuidString
            for index in 0..<scan.pageCount {
                autoreleasepool {
                    let image = SheetScannerPlugin.resized(scan.imageOfPage(at: index), maxSide: 2200)
                    let url = FileManager.default.temporaryDirectory
                        .appendingPathComponent("scan-\(batch)-\(index).jpg")
                    if let data = image.jpegData(compressionQuality: 0.85),
                       (try? data.write(to: url)) != nil {
                        paths.append(url.absoluteString)
                    }
                }
            }
            if paths.count == scan.pageCount {
                call?.resolve(["pages": paths])
            } else {
                call?.reject("Could not save the scanned pages. Is the phone out of storage?")
            }
        }
    }

    public func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
        controller.dismiss(animated: true)
        scanCall?.resolve(["pages": [String]()])
        scanCall = nil
    }

    public func documentCameraViewController(_ controller: VNDocumentCameraViewController,
                                             didFailWithError error: Error) {
        controller.dismiss(animated: true)
        scanCall?.reject(error.localizedDescription)
        scanCall = nil
    }

    /// Input: `image` (base64 JPEG) and optional `customWords`.
    /// Output: lines with their words. Boxes are 0..1 with the origin at the TOP left.
    @objc func recognizeText(_ call: CAPPluginCall) {
        guard let base64 = call.getString("image"),
              let data = Data(base64Encoded: base64),
              let cgImage = UIImage(data: data)?.cgImage else {
            call.reject("Could not read the image.")
            return
        }
        let customWords = call.getArray("customWords", String.self) ?? []

        DispatchQueue.global(qos: .userInitiated).async {
            let request = VNRecognizeTextRequest()
            request.recognitionLevel = .accurate
            request.recognitionLanguages = ["en-US"]
            // Names are not dictionary words, so only correct towards the class list.
            request.usesLanguageCorrection = !customWords.isEmpty
            request.customWords = customWords
            request.minimumTextHeight = 0

            do {
                try VNImageRequestHandler(cgImage: cgImage, options: [:]).perform([request])
            } catch {
                call.reject("Text recognition failed: \(error.localizedDescription)")
                return
            }

            var lines: [[String: Any]] = []
            for observation in request.results ?? [] {
                guard let best = observation.topCandidates(1).first else { continue }
                let text = best.string
                var words: [[String: Any]] = []
                var start = text.startIndex
                while start < text.endIndex {
                    if text[start].isWhitespace {
                        start = text.index(after: start)
                        continue
                    }
                    var end = start
                    while end < text.endIndex && !text[end].isWhitespace {
                        end = text.index(after: end)
                    }
                    if let rectangle = try? best.boundingBox(for: start..<end) {
                        var word = SheetScannerPlugin.box(rectangle.boundingBox)
                        word["text"] = String(text[start..<end])
                        words.append(word)
                    }
                    start = end
                }
                var line = SheetScannerPlugin.box(observation.boundingBox)
                line["text"] = text
                line["confidence"] = Double(best.confidence)
                line["words"] = words
                lines.append(line)
            }
            call.resolve(["lines": lines])
        }
    }

    /// Pictures from earlier scans have already been copied into the app's storage.
    private static func removeOldScans() {
        let files = FileManager.default
        let folder = files.temporaryDirectory
        for name in (try? files.contentsOfDirectory(atPath: folder.path)) ?? [] where name.hasPrefix("scan-") {
            try? files.removeItem(at: folder.appendingPathComponent(name))
        }
    }

    private static func box(_ rect: CGRect) -> [String: Any] {
        return [
            "x": Double(rect.minX),
            "y": Double(1 - rect.maxY),
            "w": Double(rect.width),
            "h": Double(rect.height)
        ]
    }

    private static func resized(_ image: UIImage, maxSide: CGFloat) -> UIImage {
        let width = image.size.width * image.scale
        let height = image.size.height * image.scale
        let factor = min(1, maxSide / max(width, height))
        let size = CGSize(width: (width * factor).rounded(), height: (height * factor).rounded())
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
    }
}
