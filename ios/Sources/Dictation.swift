import SwiftUI
import AVFoundation
import Speech
import WhisperKit

@MainActor
final class Dictation: ObservableObject {
    static let shared = Dictation()
    enum State { case idle, listening, thinking }

    @Published var state: State = .idle
    @Published var level: CGFloat = 0
    @Published var modelReady = true
    @Published var modelError: String?

    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    @Published private(set) var latest = ""
    private var waiting: CheckedContinuation<String, Never>?
    private var streaming = false
    private var recorder: AVAudioRecorder?
    private var meter: Timer?
    private let file = FileManager.default.temporaryDirectory.appendingPathComponent("bakery-voice.wav")
    var hints: [String] = []

    private var kit: WhisperKit?
    private var loading: Task<Bool, Never>?
    private let modelName = "openai_whisper-base"

    func prepare() async -> Bool {
        if kit != nil { return true }
        if let loading { return await loading.value }
        let task = Task { () -> Bool in
            do { self.kit = try await WhisperKit(WhisperKitConfig(model: self.modelName)); self.modelError = nil; return true }
            catch { self.modelError = error.localizedDescription; return false }
        }
        loading = task
        let ok = await task.value
        loading = nil
        return ok
    }

    func start() async -> Bool {
        guard state == .idle else { return false }
        let allowed = await withCheckedContinuation { c in AVAudioApplication.requestRecordPermission { c.resume(returning: $0) } }
        guard allowed else { return false }
        if await startLive() { return true }
        do {
            let audio = AVAudioSession.sharedInstance()
            try audio.setCategory(.record, mode: .measurement, options: [])
            try audio.setActive(true)
            let settings: [String: Any] = [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 16000, AVNumberOfChannelsKey: 1, AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false]
            let r = try AVAudioRecorder(url: file, settings: settings)
            r.isMeteringEnabled = true
            guard r.record() else { return false }
            recorder = r
            state = .listening
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            meter = Timer.scheduledTimer(withTimeInterval: 0.06, repeats: true) { [weak self] _ in
                Task { @MainActor in
                    guard let self, let r = self.recorder else { return }
                    r.updateMeters()
                    self.level = CGFloat(max(0, min(1, (r.averagePower(forChannel: 0) + 55) / 55)))
                }
            }
            Task { _ = await prepare() }
            return true
        } catch { return false }
    }

    private func startLive() async -> Bool {
        let granted = await withCheckedContinuation { c in SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0 == .authorized) } }
        guard granted, let recognizer = SFSpeechRecognizer(locale: Locale(identifier: localeId)), recognizer.isAvailable else { return false }
        do {
            let audio = AVAudioSession.sharedInstance()
            try audio.setCategory(.record, mode: .measurement, options: [])
            try audio.setActive(true, options: .notifyOthersOnDeactivation)
            let req = SFSpeechAudioBufferRecognitionRequest()
            req.shouldReportPartialResults = true
            req.addsPunctuation = true
            req.contextualStrings = hints
            if recognizer.supportsOnDeviceRecognition { req.requiresOnDeviceRecognition = true }
            latest = ""
            task = recognizer.recognitionTask(with: req) { [weak self] result, error in
                Task { @MainActor in
                    guard let self else { return }
                    if let result { self.latest = result.bestTranscription.formattedString; if result.isFinal { self.finishLive(self.latest) } }
                    else if error != nil { self.finishLive(self.latest) }
                }
            }
            let input = engine.inputNode
            let format = input.outputFormat(forBus: 0)
            input.removeTap(onBus: 0)
            input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
                req.append(buffer)
                guard let data = buffer.floatChannelData?[0] else { return }
                let n = Int(buffer.frameLength); var sum: Float = 0
                for i in 0..<n { sum += data[i] * data[i] }
                let rms = n > 0 ? sqrt(sum / Float(n)) : 0
                let l = CGFloat(max(0, min(1, (20 * log10(max(rms, 0.00001)) + 50) / 50)))
                Task { @MainActor in self?.level = l }
            }
            engine.prepare()
            try engine.start()
            request = req; streaming = true; state = .listening
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            return true
        } catch { teardownLive(); return false }
    }

    private func finishLive(_ text: String) {
        guard let c = waiting else { return }
        waiting = nil
        c.resume(returning: text)
    }

    private func teardownLive() {
        if engine.isRunning { engine.stop() }
        engine.inputNode.removeTap(onBus: 0)
        request?.endAudio(); request = nil
        task?.cancel(); task = nil
        streaming = false
    }

    func cancel() {
        meter?.invalidate(); meter = nil
        recorder?.stop(); recorder = nil
        if streaming { teardownLive(); finishLive("") }
        state = .idle; level = 0
    }

    func stop() async -> String {
        guard state == .listening else { return "" }
        if streaming {
            state = .thinking; level = 0
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            if engine.isRunning { engine.stop() }
            engine.inputNode.removeTap(onBus: 0)
            request?.endAudio()
            let text: String = await withCheckedContinuation { c in
                waiting = c
                Task { @MainActor in try? await Task.sleep(nanoseconds: 2_500_000_000); self.finishLive(self.latest) }
            }
            task?.cancel(); task = nil; request = nil; streaming = false
            state = .idle
            return text.replacingOccurrences(of: "\\[[A-Za-z_ ]*\\]|\\([A-Za-z_ ]*\\)", with: "", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        meter?.invalidate(); meter = nil
        recorder?.stop(); recorder = nil
        level = 0
        state = .thinking
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        defer { state = .idle }
        return await transcribe(file)
    }

    private var localeId: String {
        switch currentLang { case .es: return "es-US"; case .fr: return "fr-FR"; case .fa: return "fa-IR"; default: return "en-US" }
    }

    func transcribe(_ url: URL) async -> String {
        if let kit {
            do {
                let options = DecodingOptions(task: .transcribe, language: nil, detectLanguage: true, skipSpecialTokens: true, withoutTimestamps: true)
                let results = try await kit.transcribe(audioPath: url.path, decodeOptions: options)
                let text = results.map(\.text).joined(separator: " ").replacingOccurrences(of: "\\[[A-Za-z_ ]*\\]|\\([A-Za-z_ ]*\\)", with: "", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
                if !text.isEmpty { return text }
            } catch { }
        }
        return await appleTranscribe(url)
    }

    private func appleTranscribe(_ url: URL) async -> String {
        let allowed = await withCheckedContinuation { c in SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0 == .authorized) } }
        guard allowed, let recognizer = SFSpeechRecognizer(locale: Locale(identifier: localeId)), recognizer.isAvailable else { return "" }
        let request = SFSpeechURLRecognitionRequest(url: url)
        request.shouldReportPartialResults = false
        request.addsPunctuation = true
        request.contextualStrings = hints
        return await withCheckedContinuation { (c: CheckedContinuation<String, Never>) in
            var finished = false
            recognizer.recognitionTask(with: request) { result, error in
                if finished { return }
                if let result, result.isFinal { finished = true; c.resume(returning: result.bestTranscription.formattedString) }
                else if error != nil { finished = true; c.resume(returning: "") }
            }
        }
    }
}

struct MicButton: View {
    @Binding var text: String
    var digitsOnly = false
    var size: CGFloat = 30
    @ObservedObject private var dictation = Dictation.shared
    @State private var mine = false

    var body: some View {
        Button {
            Task {
                if mine, dictation.state == .listening {
                    let heard = await dictation.stop(); mine = false
                    let value = digitsOnly ? heard.filter { $0.isNumber || $0 == "+" } : heard.trimmingCharacters(in: CharacterSet(charactersIn: ".,!? "))
                    if !value.isEmpty { text = text.isEmpty || digitsOnly ? value : text + " " + value }
                } else if dictation.state == .idle { mine = await dictation.start() }
            }
        } label: {
            ZStack {
                Circle().fill(mine ? AnyShapeStyle(Theme.glowGradient) : AnyShapeStyle(Theme.goldSoft))
                if mine && dictation.state == .thinking { ProgressView().scaleEffect(0.6) }
                else { Image(systemName: mine ? "waveform" : "mic.fill").font(.sized(size * 0.45, weight: .bold)).foregroundStyle(mine ? Theme.black : Theme.goldDeep).symbolEffect(.variableColor.iterative, isActive: mine) }
            }
            .frame(width: size, height: size)
            .overlay(Circle().stroke(Theme.goldLine, lineWidth: 1))
            .scaleEffect(mine ? 1.0 + dictation.level * 0.18 : 1)
        }
        .buttonStyle(.plain).accessibilityLabel("Speak")
    }
}
