import Foundation

// StaffModels also references the order detail screen in CakeRequestOne.
// Only the production response is decoded here. No SwiftUI views are needed.
struct Order: Codable {}

let decoder = JSONDecoder()
decoder.keyDecodingStrategy = .convertFromSnakeCase
do {
    let data = FileHandle.standardInput.readDataToEndOfFile()
    let production = try decoder.decode(Production.self, from: data)
    let orders = production.sections.flatMap(\.lines).flatMap(\.orders)
    let summary = orders.map { order in
        [order.customer, order.customerFlags?.notes ?? "", order.customerFlags?.allergens.joined(separator: ",") ?? ""]
    }
    FileHandle.standardOutput.write(try JSONEncoder().encode(summary))
} catch {
    FileHandle.standardError.write(Data("Production decoding failed: \(error)\n".utf8))
    exit(1)
}
