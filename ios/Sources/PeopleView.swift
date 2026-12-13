import SwiftUI

struct PeopleList: Codable { let employees: [Employee] }

struct PeopleView: View {
    @EnvironmentObject var session: Session
    @State private var rows: [Employee] = []
    @State private var editing: Employee?
    @State private var adding = false
    @State private var error: String?

    private var shown: [Employee] { rows.filter { $0.username != "bakery" } }
    private func stationName(_ e: Employee) -> String {
        guard let id = e.departmentId, let d = session.boot?.departments.first(where: { $0.id == id }) else { return t("Front counter") }
        return t(d.name)
    }

    var body: some View {
        VStack(spacing: 8) {
            HStack {
                Text(t("People")).font(Theme.serif(24)).foregroundStyle(Theme.black)
                Spacer()
                Button { adding = true } label: { Label(t("Add person"), systemImage: "plus").font(.sized(16, weight: .bold)).padding(.horizontal, 14).frame(minHeight: 44) }.buttonStyle(GoldButton())
            }.padding(.horizontal, 14).padding(.top, 8)
            if let error { Text(error).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.goldDeep) }
            List(shown) { e in
                Button { editing = e } label: {
                    HStack {
                        VStack(alignment: .leading) {
                            Text(e.name).foregroundStyle(e.active ? Theme.black : Theme.grey).strikethrough(!e.active)
                            Text(e.active ? stationName(e) : "\(stationName(e)) · \(t("Removed"))").font(.footnote).foregroundStyle(Theme.grey)
                        }
                        Spacer()
                        Image(systemName: "chevron.right").font(.footnote).foregroundStyle(Theme.grey)
                    }
                }.listRowBackground(Color.white)
            }.listStyle(.plain)
        }
        .brandedBar("People", back: true)
        .task { await load() }
        .sheet(item: $editing) { e in PersonEditor(person: e, onDone: { editing = nil; Task { await refresh() } }) }
        .sheet(isPresented: $adding) { PersonEditor(person: nil, onDone: { adding = false; Task { await refresh() } }) }
    }

    private func load() async {
        do { rows = try await session.api.get("/api/admin/employees", as: PeopleList.self).employees; error = nil } catch { self.error = error.localizedDescription }
    }
    private func refresh() async { await load(); await session.loadBoot() }
}

struct PersonEditor: View {
    @EnvironmentObject var session: Session
    let person: Employee?
    let onDone: () -> Void
    @State private var name = ""
    @State private var station: Int?
    @State private var language = "en"
    @State private var error: String?
    @State private var saving = false
    @State private var perms = Set<String>()

    var body: some View {
        VStack(spacing: 14) {
            Text(person == nil ? t("New person") : t("Edit person")).font(.sized(22, weight: .bold)).foregroundStyle(Theme.black).frame(maxWidth: .infinity, alignment: .leading)
            TextField(t("Name"), text: $name).field(mic: $name)
            VStack(alignment: .leading, spacing: 6) {
                Text(t("Works at")).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.grey)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        chip(t("Front counter"), on: station == nil) { station = nil }
                        ForEach((session.boot?.departments ?? []).sorted { ($0.sort ?? 0) < ($1.sort ?? 0) }) { d in chip(t(d.name), on: station == d.id) { station = d.id } }
                    }
                }
            }.frame(maxWidth: .infinity, alignment: .leading)
            if let p = person, !["owner", "manager"].contains(p.role) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(t("May also (the owner decides)")).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.grey)
                    FlowChips { ForEach(capabilityList, id: \.self) { c in ChipToggle(text: capabilityName(c), on: perms.contains(c)) { if session.ownerId != nil { if perms.contains(c) { perms.remove(c) } else { perms.insert(c) } } } } }
                    if session.ownerId == nil { Text(t("Pick the owner at the top to change this.")).font(.footnote).foregroundStyle(Theme.grey) }
                }.frame(maxWidth: .infinity, alignment: .leading)
            }
            Picker(t("Language"), selection: $language) { ForEach(Lang.allCases) { Text($0.own).tag($0.rawValue) } }.pickerStyle(.segmented)
            if let error { Text(error).font(.sized(14, weight: .semibold)).foregroundStyle(.red) }
            Spacer()
            if let p = person {
                Button(role: .destructive) { Task { await save(active: !p.active) } } label: { Text(p.active ? t("Remove from the app") : t("Add back")).frame(maxWidth: .infinity, minHeight: 44) }.buttonStyle(OutlineButton())
            }
            HStack(spacing: 12) {
                Button { onDone() } label: { Text(t("Cancel")) }.buttonStyle(OutlineButton())
                Button { Task { await save(active: person?.active ?? true) } } label: { Text(t("Save")) }.buttonStyle(GoldButton()).disabled(saving || name.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
        .padding(18).background(Theme.paper.ignoresSafeArea()).presentationDetents([.medium, .large])
        .onAppear { if let p = person { name = p.name; station = p.departmentId; language = p.language ?? "en"; perms = Set(p.permissions ?? []) } }
    }

    private func chip(_ text: String, on: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) { Text(text).font(.sized(15, weight: .semibold)).padding(.horizontal, 14).frame(minHeight: 38).background(on ? Theme.black : Color.white, in: Capsule()).foregroundStyle(on ? Color.white : Theme.black).overlay(Capsule().stroke(Theme.black, lineWidth: 1.5)) }
    }

    private func save(active: Bool) async {
        saving = true; defer { saving = false }
        var body: [String: Any] = ["name": name.trimmingCharacters(in: .whitespaces), "language": language, "station_id": station as Any? ?? NSNull()]
        if person != nil { body["active"] = active }
        do {
            try await session.api.send(person == nil ? "POST" : "PUT", person == nil ? "/api/admin/employees" : "/api/admin/employees/\(person!.id)", body: body)
            if let p = person, let owner = session.ownerId, !["owner", "manager"].contains(p.role), Set(p.permissions ?? []) != perms {
                try await session.api.send("PUT", "/api/admin/employees/\(p.id)/permissions", body: ["person_id": owner, "permissions": Array(perms)])
            }
            onDone()
        } catch { self.error = error.localizedDescription }
    }
}


let capabilityList = ["sales", "points", "quotes", "online_settings", "export"]
func capabilityName(_ c: String) -> String {
    switch c { case "sales": return t("See sales"); case "points": return t("Change points"); case "quotes": return t("Price cakes"); case "online_settings": return t("Online ordering settings"); case "export": return t("Export customers"); default: return c }
}
