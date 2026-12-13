import ExpoModulesCore
import AVFoundation
import Foundation
import Security
import UIKit
import UniformTypeIdentifiers
import UserNotifications

public final class StudioDeviceModule: Module {
  private struct Session: Codable {
    let id: String
    let title: String
    let at: Double
  }

  private var recorder: AVAudioRecorder?
  private var active: Session?
  private let fm = FileManager.default
  private let maximumDuration: TimeInterval = 2_400
  private var paused = false
  private var photoPicker: StudioPhotoPicker?

  private func connectionQuery() -> [String: Any] {
    [kSecClass as String: kSecClassGenericPassword,
     kSecAttrService as String: Bundle.main.bundleIdentifier ?? "com.omarshagouri.omarstudio",
     kSecAttrAccount as String: "studio.backend.v1"]
  }

  private func fail(_ message: String) -> NSError {
    NSError(domain: "StudioDevice", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
  }

  private func root() throws -> URL {
    var url = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      .appendingPathComponent("OmarStudio", isDirectory: true)
    try fm.createDirectory(at: url, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try url.setResourceValues(values)
    return url
  }

  private func file(_ id: String, _ ext: String) throws -> URL {
    guard UUID(uuidString: id) != nil else { throw fail("Invalid recording identifier") }
    return try root().appendingPathComponent(id).appendingPathExtension(ext)
  }

  private func recovered(_ session: Session) throws -> [String: Any]? {
    let url = try file(session.id, "m4a")
    guard let audio = try? AVAudioPlayer(contentsOf: url), audio.duration.isFinite, audio.duration > 0 else { return nil }
    return ["id": session.id, "title": session.title, "startedAt": session.at, "status": "pending",
            "durationMs": floor(audio.duration * 1000), "audioUri": url.absoluteString, "transcript": ""]
  }

  private func finish() {
    recorder?.stop()
    recorder = nil
    active = nil
    paused = false
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  public func definition() -> ModuleDefinition {
    Name("StudioDevice")

    AsyncFunction("permission") { (promise: Promise) in
      AVAudioSession.sharedInstance().requestRecordPermission { promise.resolve($0) }
    }.runOnQueue(.main)

    AsyncFunction("start") { (title: String) in
      guard self.active == nil else { throw self.fail("A recording already exists") }
      let session = Session(id: UUID().uuidString, title: title, at: Date().timeIntervalSince1970 * 1000)
      let url = try self.file(session.id, "m4a")
      let journal = try self.file(session.id, "pending")
      let audioSession = AVAudioSession.sharedInstance()
      do {
        try JSONEncoder().encode(session).write(to: journal, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        try audioSession.setCategory(.record, mode: .default)
        try audioSession.setActive(true)
        let settings: [String: Any] = [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 24000, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 48000]
        let recorder = try AVAudioRecorder(url: url, settings: settings)
        guard recorder.prepareToRecord(), recorder.record(forDuration: self.maximumDuration) else { throw self.fail("Microphone could not start") }
        self.recorder = recorder
        self.active = session
      } catch {
        try? self.fm.removeItem(at: url)
        try? self.fm.removeItem(at: journal)
        try? audioSession.setActive(false)
        throw error
      }
    }.runOnQueue(.main)

    AsyncFunction("stop") { () -> [String: Any] in
      guard let session = self.active else { throw self.fail("No active recording") }
      self.finish()
      guard let meeting = try self.recovered(session) else { throw self.fail("Recording ended without playable audio") }
      return meeting
    }.runOnQueue(.main)

    AsyncFunction("pause") {
      guard let recorder = self.recorder, recorder.isRecording else {
        throw self.fail("There is no running recording to pause")
      }
      recorder.pause()
      self.paused = true
    }.runOnQueue(.main)

    AsyncFunction("resume") {
      guard let recorder = self.recorder, !recorder.isRecording else {
        throw self.fail("There is no paused recording to resume")
      }
      let remaining = self.maximumDuration - recorder.currentTime
      guard remaining > 0 else { throw self.fail("Recording limit reached. Stop to save your audio.") }
      try AVAudioSession.sharedInstance().setActive(true)
      guard recorder.record(forDuration: remaining) else { throw self.fail("Microphone could not resume") }
      self.paused = false
    }.runOnQueue(.main)

    AsyncFunction("status") { () -> [String: Any] in
      let state = self.recorder?.isRecording == true ? "recording" : self.paused ? "paused" : "interrupted"
      return ["state": state, "elapsedMs": (self.recorder?.currentTime ?? 0) * 1000]
    }.runOnQueue(.main)

    AsyncFunction("recoverRecordings") { () -> [[String: Any]] in
      let urls = try self.fm.contentsOfDirectory(at: self.root(), includingPropertiesForKeys: nil)
      return try urls.filter { $0.pathExtension == "pending" }.compactMap { url in
        guard let bytes = try? Data(contentsOf: url),
              let session = try? JSONDecoder().decode(Session.self, from: bytes),
              session.id == url.deletingPathExtension().lastPathComponent,
              session.id != self.active?.id else { return nil }
        return try? self.recovered(session)
      }
    }.runOnQueue(.main)

    AsyncFunction("acknowledgeRecordings") { (ids: [String]) in
      for id in ids where UUID(uuidString: id) != nil {
        let journal = try self.file(id, "pending")
        if self.fm.fileExists(atPath: journal.path) { try self.fm.removeItem(at: journal) }
      }
    }.runOnQueue(.main)

    AsyncFunction("readConnection") { () throws -> String? in
      var query = self.connectionQuery()
      query[kSecReturnData as String] = true
      var item: CFTypeRef?
      let status = SecItemCopyMatching(query as CFDictionary, &item)
      if status == errSecItemNotFound { return nil }
      guard status == errSecSuccess, let data = item as? Data,
            let value = String(data: data, encoding: .utf8) else {
        throw self.fail("Could not read the backend connection from Keychain")
      }
      return value
    }

    AsyncFunction("writeConnection") { (value: String?) in
      let query = self.connectionQuery()
      guard let value else {
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
          throw self.fail("Could not clear the backend connection")
        }
        return
      }
      let data = Data(value.utf8)
      var attributes = query
      attributes[kSecValueData as String] = data
      attributes[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
      var status = SecItemAdd(attributes as CFDictionary, nil)
      if status == errSecDuplicateItem {
        status = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
      }
      guard status == errSecSuccess else { throw self.fail("Could not save the backend connection in Keychain") }
    }

    AsyncFunction("pickPhoto") { (source: String, promise: Promise) in
      guard self.photoPicker == nil,
            let view = self.appContext?.utilities?.currentViewController(),
            view.viewIfLoaded?.window != nil else {
        return promise.reject(self.fail("A photo picker is already open or the app is inactive."))
      }
      guard source == "camera" || source == "library" else {
        return promise.reject(self.fail("Invalid photo source."))
      }
      let picker = StudioPhotoPicker(promise: promise) { [weak self] in self?.photoPicker = nil }
      self.photoPicker = picker
      picker.present(from: view, source: source)
    }.runOnQueue(.main)

    AsyncFunction("scheduleReminder") { (id: String, at: Double) async throws -> Bool in
      guard !id.isEmpty, id.count <= 100, at.isFinite, at > Date().timeIntervalSince1970 * 1000 else {
        throw self.fail("Choose a reminder time in the future.")
      }
      let center = UNUserNotificationCenter.current()
      guard try await center.requestAuthorization(options: [.alert, .sound]) else { return false }
      let content = UNMutableNotificationContent()
      content.title = "Omar Studio"
      content.body = "You have a scheduled task. Open Omar Studio to review it."
      content.sound = .default
      let interval = max(1, at / 1000 - Date().timeIntervalSince1970)
      let trigger = UNTimeIntervalNotificationTrigger(timeInterval: interval, repeats: false)
      try await center.add(UNNotificationRequest(identifier: "studio.task." + id, content: content, trigger: trigger))
      return true
    }

    AsyncFunction("cancelReminder") { (id: String) in
      let center = UNUserNotificationCenter.current()
      center.removePendingNotificationRequests(withIdentifiers: ["studio.task." + id])
      center.removeDeliveredNotifications(withIdentifiers: ["studio.task." + id])
    }

    AsyncFunction("copyText") { (value: String) in
      UIPasteboard.general.setItems([[UTType.utf8PlainText.identifier: value]], options: [
        .localOnly: true, .expirationDate: Date().addingTimeInterval(120)
      ])
    }.runOnQueue(.main)
  }
}
