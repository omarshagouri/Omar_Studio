import ExpoModulesCore
import Foundation
import PhotosUI
import UIKit
import UniformTypeIdentifiers

final class StudioPhotoPicker: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate,
    PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
  private let promise: Promise
  private let finished: () -> Void
  private var settled = false

  init(promise: Promise, finished: @escaping () -> Void) {
    self.promise = promise
    self.finished = finished
  }

  func present(from presenter: UIViewController, source: String) {
    if source == "camera" {
      guard UIImagePickerController.isSourceTypeAvailable(.camera) else {
        finish(error: "No camera is available on this device.")
        return
      }
      let picker = UIImagePickerController()
      picker.sourceType = .camera
      picker.mediaTypes = [UTType.image.identifier]
      picker.delegate = self
      picker.modalPresentationStyle = .fullScreen
      presenter.present(picker, animated: true)
    } else {
      var config = PHPickerConfiguration(photoLibrary: .shared())
      config.filter = .images
      config.selectionLimit = 1
      let picker = PHPickerViewController(configuration: config)
      picker.delegate = self
      picker.presentationController?.delegate = self
      presenter.present(picker, animated: true)
    }
  }

  func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
    picker.dismiss(animated: true) { self.finish() }
  }

  func imagePickerController(_ picker: UIImagePickerController,
      didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
    let image = info[.originalImage] as? UIImage
    picker.dismiss(animated: true) { self.save(image) }
  }

  func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    picker.dismiss(animated: true)
    guard let provider = results.first?.itemProvider else { finish(); return }
    provider.loadObject(ofClass: UIImage.self) { item, _ in
      DispatchQueue.main.async { self.save(item as? UIImage) }
    }
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    finish()
  }

  private func save(_ image: UIImage?) {
    guard !settled else { return }
    guard let image, image.size.width > 0, image.size.height > 0 else {
      finish(error: "The selected photo could not be opened.")
      return
    }
    let scale = min(1, 2048 / max(image.size.width, image.size.height))
    let size = CGSize(width: max(1, image.size.width * scale), height: max(1, image.size.height * scale))
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    let rendered = UIGraphicsImageRenderer(size: size, format: format).image { _ in
      image.draw(in: CGRect(origin: .zero, size: size))
    }
    guard let bytes = rendered.jpegData(compressionQuality: 0.85) else {
      finish(error: "The photo could not be saved.")
      return
    }
    let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathExtension("jpg")
    do {
      try bytes.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
      finish(url: url)
    } catch {
      finish(error: "The photo could not be saved on this device.")
    }
  }

  private func finish(url: URL? = nil, error: String? = nil) {
    guard !settled else { return }
    settled = true
    if let error { promise.reject("STUDIO_PHOTO", error) }
    else { promise.resolve(url?.absoluteString) }
    finished()
  }
}
