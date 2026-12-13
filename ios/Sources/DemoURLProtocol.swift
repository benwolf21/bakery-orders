import Foundation

/// Answers every request to the demo address from the engine inside the phone, and the product photos from the app itself.
final class DemoURLProtocol: URLProtocol {
    private var requestId: Int?

    override class func canInit(with request: URLRequest) -> Bool { request.url?.host == DemoEngine.host }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        guard let url = request.url else { return }
        if url.path.hasPrefix("/products/") { return serveBundledFile(url) }
        if url.path.contains("/photos/inspo-"), let name = url.path.components(separatedBy: "/photos/inspo-").last, let u = URL(string: "/products/inspo/" + name, relativeTo: url) { return serveBundledFile(u.absoluteURL) }
        var path = url.path
        if let query = url.query { path += "?" + query }
        var body = request.httpBody
        if body == nil, let stream = request.httpBodyStream {
            stream.open(); defer { stream.close() }
            var data = Data(); var buffer = [UInt8](repeating: 0, count: 16_384)
            while stream.hasBytesAvailable { let n = stream.read(&buffer, maxLength: buffer.count); if n <= 0 { break }; data.append(buffer, count: n) }
            body = data
        }
        let reply = DemoEngine.Reply(
            head: { [weak self] status, headers in
                guard let self, let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) else { return }
                self.client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            },
            data: { [weak self] data in if let self { self.client?.urlProtocol(self, didLoad: data) } },
            end: { [weak self] in if let self { self.client?.urlProtocolDidFinishLoading(self) } }
        )
        requestId = DemoEngine.shared.perform(method: request.httpMethod ?? "GET", path: path, headers: request.allHTTPHeaderFields ?? [:], body: body, reply: reply)
    }

    override func stopLoading() { if let requestId { DemoEngine.shared.cancel(requestId) } }

    private func serveBundledFile(_ url: URL) {
        guard let root = Bundle.main.resourceURL, let data = try? Data(contentsOf: root.appendingPathComponent(url.path)),
              let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["content-type": "image/jpeg"]) else {
            client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: [:])!, cacheStoragePolicy: .notAllowed)
            client?.urlProtocolDidFinishLoading(self); return
        }
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: data)
        client?.urlProtocolDidFinishLoading(self)
    }
}
