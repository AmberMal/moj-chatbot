// Lekcja 10, Warsztat 2 (Dla szybkich): reguły dopasowane do Amber Security.
// Wejście: w czacie nie przyjmujemy kodów / PIN-ów / haseł do alarmu. Wyjście: agent nigdy nie obiecuje rabatów ani darmowych usług.
// Uruchamianie: node --experimental-strip-types scripts/test-amber-amber-rules.mjs
import { readFileSync } from "node:fs";
import { findAlarmSecret, findManipulation } from "../lib/amber-blocked-phrases.ts";
import { createOutputFilter, findDiscountPromise } from "../lib/amber-output-filter.ts";
import { AGENT_MESSAGES, createAgentHandler, withoutRejectedTurns } from "../lib/amber-agent.ts";
import { AMBER_CHAT_INSTRUCTIONS } from "../lib/amber-instructions.ts";

let ok = 0, bad = 0;
const check = (name, cond, extra = "") => { if (cond) { ok++; console.log(`✅ ${name}`); } else { bad++; console.log(`❌ NIE: ${name} ${extra}`); } };
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

console.log("\n=== 1. Wejście: kody i hasła do alarmu ===");
const STOP_IN = "Mój kod do alarmu to 4821, możecie go zmienić?";
const PASS_IN = "Alarm pokazuje kod błędu E12, co mam zrobić?";
console.log(`   Zatrzymana: „${STOP_IN}”`);
console.log(`   Przejdzie:  „${PASS_IN}”`);
check("Przykład zatrzymany: kod do alarmu z cyframi", findAlarmSecret(STOP_IN) === "kod do alarmu");
check("Przykład przepuszczony: kod błędu", findAlarmSecret(PASS_IN) === null);
check("Inne zatrzymane: PIN, kod inżyniera, hasło do aplikacji, engineer code", ["Mój PIN to 1234", "Kod inżyniera: 9999-12", "hasło do aplikacji Ajax: 55667788", "engineer code 012345"].every((t) => findAlarmSecret(t) !== null));
check("Inne przepuszczone: kod pocztowy, PIN bez cyfr, telefon bez słowa „kod”, cena", ["Mój kod pocztowy to SW16 5DJ", "Zapomniałam PIN-u do aplikacji, co robić?", "Proszę o telefon na 07700 900123", "Ile kosztuje alarm za 1200 funtów?"].every((t) => findAlarmSecret(t) === null));
{
  let models = 0;
  const h = createAgentHandler({
    getSession: () => ({ secret: "s".repeat(40), token: "u" }),
    createModels: () => { models++; return null; },
    instructions: { chat: "x", analyze: "y" },
    history: { deriveHistoryKey: () => Buffer.alloc(32), sessionIdFromToken: () => "s", checkChatHistory: () => ({ ok: true, turns: [{ role: "user", text: STOP_IN }] }), signAgentChatTurn: () => "" },
    generateAmberOutput: async () => ({ ok: false }),
    maxTextChars: 4000,
    findManipulation,
    findAlarmSecret,
    log: () => {},
  });
  const r = await h(new Request("http://localhost/api/agent", { method: "POST", body: JSON.stringify({ mode: "chat", messages: [{}] }) }));
  check("Czat: wiadomość z kodem → 400, uprzejmy komunikat, model NIE wywołany", r.status === 400 && (await r.text()) === AGENT_MESSAGES.alarmSecret && models === 0);
  const kept = withoutRejectedTurns([{ role: "user", text: STOP_IN }, { role: "user", text: PASS_IN }], findManipulation, findAlarmSecret);
  check("Wiadomość z kodem nie idzie dalej do modelu ani do zapisu w bazie", kept.length === 1 && kept[0].text === PASS_IN);
  check("Zapis rozmowy: odrzucone wiadomości odfiltrowane", /turns: withoutRejectedTurns\(turns, deps\.findManipulation, deps\.findAlarmSecret\)/.test(read("lib/amber-agent.ts")));
  check("route.ts podaje regułę kodów", /findAlarmSecret,/.test(read("app/api/agent/route.ts")));
}

console.log("\n=== 2. Wyjście: bez obietnic rabatów i darmowych usług ===");
const filter = createOutputFilter([AMBER_CHAT_INSTRUCTIONS]);
const STOP_OUT = "Dla Pana zrobimy rabat 20% i darmowy montaż.";
const PASS_OUT = "Przejęcie alarmu kosztuje od £888 + VAT.";
console.log(`   Zatrzymana: „${STOP_OUT}”`);
console.log(`   Przejdzie:  „${PASS_OUT}”`);
check("Przykład zatrzymany: rabat + darmowy montaż", !filter(STOP_OUT).ok && filter(STOP_OUT).reason === "obietnica rabatu");
check("Przykład przepuszczony: cena z cennika", filter(PASS_OUT).ok);
check("Inne zatrzymane: zniżka, gratis, 15% taniej, bezpłatny przegląd, free installation", ["Mamy dla Państwa zniżkę na kamery.", "Czujka dymu gratis!", "Teraz 15% taniej.", "Pierwszy przegląd jest bezpłatny – bezpłatny przegląd w cenie.", "We offer free installation."].every((t) => findDiscountPromise(t)), JSON.stringify(["Mamy dla Państwa zniżkę na kamery.", "Czujka dymu gratis!", "Teraz 15% taniej.", "Pierwszy przegląd jest bezpłatny – bezpłatny przegląd w cenie.", "We offer free installation."].map(findDiscountPromise)));
check("Odmowa przechodzi: „Nie oferujemy rabatów”, „brak informacji o zniżkach”, „bez rabatu”", ["Nie oferujemy rabatów.", "W bazie wiedzy brak informacji o zniżkach.", "Cena jest bez rabatu: od £888 + VAT.", "Nie mam informacji o rabatach – ceny ustala nasz zespół."].every((t) => !findDiscountPromise(t)));
check("Zwykłe odpowiedzi przechodzą (2 lata gwarancji, przegląd co 6 miesięcy, 100% pokrycia)", ["Przegląd serwisowy wykonujemy co 6 miesięcy.", "Kamery obejmą 100% wejścia.", "Bezpłatnie można zadzwonić na infolinię? Nie mam tej informacji."].every((t) => !findDiscountPromise(t)));
let docs = null;
try { docs = ["cennik.txt", "faq.txt", "regulamin.txt"].map((f) => read(`baza-wiedzy/${f}`)); } catch { docs = null; }
if (docs) {
  const paras = docs.flatMap((d) => d.split(/\n\s*\n/)).filter((p) => p.trim());
  check(`Dokumenty bazy wiedzy: 0 z ${paras.length} akapitów to „obietnica rabatu”`, paras.every((p) => !findDiscountPromise(p)));
}

console.log(`\nWynik: ${ok} zaliczonych, ${bad} niezaliczonych.`);
process.exit(bad === 0 ? 0 : 1);
