import SwiftUI

enum Lang: String, CaseIterable, Identifiable {
    case en, es, fr, fa
    var id: String { rawValue }
    var own: String { switch self { case .en: return "English"; case .es: return "Español"; case .fr: return "Français"; case .fa: return "فارسی" } }
    var rtl: Bool { self == .fa }
}

/// The language the person chose. Set once at sign-in and whenever they change it in More.
nonisolated(unsafe) var currentLang: Lang = Lang(rawValue: UserDefaults.standard.string(forKey: "language") ?? "") ?? .en

/// Translate by the English text; fill %@ and %d with the arguments. Falls back to the English when a phrase has no translation yet.
let paymentMethods = ["Cash", "Card", "Zelle", "Venmo", "Check", "Gift card"]

func t(_ key: String, _ args: CVarArg...) -> String {
    let template = currentLang == .en ? key : (Strings.table[key]?[currentLang] ?? StringsMore.table[key]?[currentLang] ?? key)
    return args.isEmpty ? template : String(format: template, arguments: args)
}

func payText(_ status: String, _ balanceCents: Int) -> String {
    switch status {
    case "paid": return t("Paid")
    case "partial": return t("Partly paid · %@ due", money(balanceCents))
    default: return t("Unpaid · %@ due", money(balanceCents))
    }
}

func statusLabel(_ status: String) -> String {
    switch status {
    case "new": return t("New"); case "acknowledged": return t("Acknowledged"); case "preparing": return t("Preparing")
    case "ready": return t("Ready"); case "canceled": return t("Canceled"); default: return status
    }
}

enum Names {
    static let days: [Lang: [String]] = [
        .en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
        .es: ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"],
        .fr: ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"],
        .fa: ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه"],
    ]
    static let months: [Lang: [String]] = [
        .en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
        .es: ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"],
        .fr: ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."],
        .fa: ["ژانویه", "فوریه", "مارس", "آوریل", "مه", "ژوئن", "ژوئیه", "اوت", "سپتامبر", "اکتبر", "نوامبر", "دسامبر"],
    ]
}
