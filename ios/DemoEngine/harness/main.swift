import Foundation
let engine = DemoEngine.shared
engine.scriptURL = URL(fileURLWithPath: CommandLine.arguments[1])
engine.databasePath = CommandLine.arguments[2]
engine.reset()

func call(_ method: String, _ path: String, _ body: String? = nil) -> (Int, String) {
    let sem = DispatchSemaphore(value: 0)
    var status = 0; var text = ""
    engine.perform(method: method, path: path, headers: ["x-bakery": "1", "content-type": "application/json"], body: body.map { Data($0.utf8) }, reply: .init(
        head: { s, _ in status = s }, data: { text += String(decoding: $0, as: UTF8.self) }, end: { sem.signal() }))
    if sem.wait(timeout: .now() + 20) == .timedOut { return (-1, "timeout") }
    return (status, text)
}
func json(_ text: String) -> [String: Any] { (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any] ?? [:] }
var failures = 0
func check(_ name: String, _ ok: Bool, _ detail: String = "") { print(ok ? "PASS" : "FAIL", name, ok ? "" : detail); if !ok { failures += 1 } }

var (s, t) = call("POST", "/api/login", #"{"username":"counter1","password":"demo1234"}"#); check("login", s == 200, t)
// live stream
var streamed = ""
var streamHead = 0
engine.perform(method: "GET", path: "/api/events", headers: ["accept": "text/event-stream"], body: nil, reply: .init(head: { s, _ in streamHead = s }, data: { streamed += String(decoding: $0, as: UTF8.self) }, end: {}))

(s, t) = call("GET", "/api/me"); check("cookie kept (signed in)", json(t)["employee"] is [String: Any], t)
(s, t) = call("GET", "/api/orders"); let before = (json(t)["orders"] as? [[String: Any]])?.count ?? 0; check("five sample orders", before == 5, "\(before)")
(s, t) = call("GET", "/api/bootstrap"); let boot = json(t)
let products = boot["products"] as? [[String: Any]] ?? []
func pid(_ name: String) -> Int { (products.first { $0["name"] as? String == name }?["id"] as? Int) ?? 0 }
let today = String((boot["now"] as? String ?? "2026-11-05").prefix(10))
let fmt = DateFormatter(); fmt.dateFormat = "yyyy-MM-dd"; fmt.timeZone = TimeZone(identifier: "UTC")
let day = fmt.string(from: Calendar(identifier: .gregorian).date(byAdding: .day, value: 1, to: fmt.date(from: today)!)!)
let order = """
{"client_token":"h-1","customer_name":"Test Person","customer_phone":"310-555-0199","pickup_at":"\(day)T14:00","payment_status":"unpaid","paid_cents":0,"payment_method":"",
"items":[{"product_id":\(pid("Croissant, Regular")),"qty":3},{"product_id":\(pid("Petit Pain Cake, 8″")),"qty":1,"instructions":"Happy Birthday"}]}
"""
(s, t) = call("POST", "/api/orders", order); check("create order", s == 201 || s == 200, t)
let created = (json(t)["order"] as? [String: Any]) ?? [:]
let oid = created["id"] as? Int ?? 0
let tasks = created["tasks"] as? [[String: Any]] ?? []
check("split into stations", tasks.count == 2, "\(tasks.count)")
Thread.sleep(forTimeInterval: 0.5)
check("live event arrived", streamHead == 200 && streamed.contains("event: change"), streamed)
(s, t) = call("POST", "/api/orders", order); check("double send is one order", (json(t)["duplicate"] as? Bool) == true, t)
(s, t) = call("POST", "/api/orders", #"{"client_token":"h-2","customer_name":"","customer_phone":"","pickup_at":"","items":[]}"#); check("bad order refused with message", s == 400 && t.contains("fields"), t)
(s, t) = call("POST", "/api/login", #"{"username":"cakes","password":"demo1234"}"#); check("switch to cakes station", s == 200, t)
for task in tasks { let id = task["id"] as! Int; (s, t) = call("POST", "/api/tasks/\(id)/ready"); if s != 200 { print("  task", id, s, t.prefix(120)) } }
(s, t) = call("GET", "/api/orders/\(oid)"); print("  status after tasks:", (json(t)["order"] as? [String: Any])?["status"] ?? "?")
(s, t) = call("POST", "/api/login", #"{"username":"counter1","password":"demo1234"}"#)
for task in tasks { let id = task["id"] as! Int; _ = call("POST", "/api/tasks/\(id)/ready") }
(s, t) = call("GET", "/api/orders/\(oid)"); let status = (json(t)["order"] as? [String: Any])?["status"] as? String
check("ready when every station is done", status == "ready", status ?? "nil")
(s, t) = call("POST", "/api/orders/\(oid)/payments", #"{"amount_cents":10000,"method":"Cash"}"#); check("payment", s == 200 || s == 201, t)
(s, t) = call("POST", "/api/orders/\(oid)/collect", #"{"confirm_balance":true}"#); check("collect", s == 200, t)
(s, t) = call("GET", "/api/alerts"); check("alerts", s == 200)
(s, t) = call("GET", "/api/products/sold-out"); print("  sold-out GET", s)
(s, t) = call("POST", "/api/voice-order", #"{"text":"two croissants for Sam at three pm tomorrow"}"#); check("voice order parse", s == 200, t.prefix(100).description)
(s, t) = call("GET", "/api/customers?q=Test"); check("customer suggestions", s == 200, t)
print(failures == 0 ? "ALL PASS" : "\(failures) FAILED")
exit(Int32(failures))
