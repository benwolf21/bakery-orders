import SwiftUI
import UIKit

enum DiskCache {
    private static func url(_ key: String) -> URL { FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("bakery-\(key).json") }
    static func save<T: Encodable>(_ key: String, _ value: T) {
        let e = JSONEncoder(); e.keyEncodingStrategy = .convertToSnakeCase
        if let data = try? e.encode(value) { try? data.write(to: url(key), options: .atomic) }
    }
    static func load<T: Decodable>(_ key: String) -> T? {
        let d = JSONDecoder(); d.keyDecodingStrategy = .convertFromSnakeCase
        guard let data = try? Data(contentsOf: url(key)) else { return nil }
        return try? d.decode(T.self, from: data)
    }
    static func remove(_ key: String) { try? FileManager.default.removeItem(at: url(key)) }
}

@MainActor
final class ImageStore {
    static let shared = ImageStore()
    private let memory = NSCache<NSString, UIImage>()
    private let net: URLSession = {
        let c = URLSessionConfiguration.default
        c.urlCache = URLCache(memoryCapacity: 60_000_000, diskCapacity: 400_000_000)
        c.requestCachePolicy = .returnCacheDataElseLoad
        c.httpMaximumConnectionsPerHost = 8
        c.protocolClasses = [DemoURLProtocol.self] + (c.protocolClasses ?? [])
        return URLSession(configuration: c)
    }()
    private var inFlight: [URL: Task<UIImage?, Never>] = [:]

    func cached(_ url: URL) -> UIImage? { memory.object(forKey: url.absoluteString as NSString) }

    func load(_ url: URL) async -> UIImage? {
        if let hit = cached(url) { return hit }
        if let running = inFlight[url] { return await running.value }
        let task = Task<UIImage?, Never> { [net] in
            guard let (data, _) = try? await net.data(from: url) else { return nil }
            return await Task.detached(priority: .userInitiated) { UIImage(data: data)?.preparingForDisplay() }.value
        }
        inFlight[url] = task
        let image = await task.value
        inFlight[url] = nil
        if let image { memory.setObject(image, forKey: url.absoluteString as NSString) }
        return image
    }

    func prefetch(_ urls: [URL]) {
        Task(priority: .utility) {
            for chunk in stride(from: 0, to: urls.count, by: 6).map({ Array(urls[$0..<min($0 + 6, urls.count)]) }) {
                await withTaskGroup(of: Void.self) { group in for u in chunk { group.addTask { _ = await ImageStore.shared.load(u) } } }
            }
        }
    }
}

struct CachedImage: View {
    let url: URL?
    @State private var loaded: UIImage?
    var body: some View {
        Group {
            if let image = loaded ?? url.flatMap({ ImageStore.shared.cached($0) }) { Image(uiImage: image).resizable().scaledToFill() }
            else { Theme.goldSoft }
        }
        .task(id: url) { if let url, ImageStore.shared.cached(url) == nil { loaded = await ImageStore.shared.load(url) } else { loaded = nil } }
    }
}
