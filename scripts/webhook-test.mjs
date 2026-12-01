// Lekcja 9, Warsztat 3: npm run webhook:test – wysyła zdarzenie testowe na http://localhost:3000/api/webhook
// z sekretem WEBHOOK_SECRET z .env.local (wbudowane process.loadEnvFile). Sekretu NIE wypisuje – jest tylko w nagłówku.
// Standard: --bad-secret → celowo zły sekret (oczekiwane 401); --bad-data → zdarzenie bez pola type (oczekiwane 400).
// Dla szybkich: --google → fikcyjna opinia Google (typ nowa_opinia_google). Drugie wysłanie tego samego = „powtórka”.
import { fileURLToPath } from "node:url";

const URL_WEBHOOK = "http://localhost:3000/api/webhook";
const BAD_SECRET = process.argv.includes("--bad-secret");
const BAD_DATA = process.argv.includes("--bad-data");
const GOOGLE = process.argv.includes("--google");
// Fikcyjna opinia z profilu Google (wymyślony autor).
const GOOGLE_EVENT = {
  event_id: "evt-g-201",
  type: "nowa_opinia_google",
  data: {
    autor: "Tom B.",
    ocena: 3,
    tresc: "The Ajax alarm was installed quickly and the engineer was very helpful. But I waited over a week for the quote and nobody called me back about the second keypad.",
  },
};
// Zdarzenie testowe z lekcji (fikcyjna opinia klienta).
const EVENT = {
  event_id: "evt-101",
  type: "nowa_opinia",
  data: {
    klient: "Irena Sowa",
    ocena: 2,
    tresc: "Kurs był ciekawy, ale kubek pękł po tygodniu i nikt nie odpisał na moją reklamację.",
  },
};

try {
  process.loadEnvFile(fileURLToPath(new URL("../.env.local", import.meta.url)));
} catch {
  console.log("❌ Nie mogę wczytać pliku .env.local w folderze projektu.");
  process.exit(1);
}
const secret = process.env.WEBHOOK_SECRET;
if (!secret) {
  console.log("❌ W pliku .env.local brakuje zmiennej WEBHOOK_SECRET.");
  process.exit(1);
}

// Zły sekret – zawsze inny niż prawdziwy (nie wypisuję żadnego).
const authSecret = BAD_SECRET ? `zly-${secret.length}-sekret-testowy` : secret;
const { type: _pominiety, ...EVENT_NO_TYPE } = EVENT;
const payload = BAD_DATA ? EVENT_NO_TYPE : GOOGLE ? GOOGLE_EVENT : EVENT;
if (BAD_SECRET) console.log(`Test: celowo ZŁY sekret – oczekiwany status 401 (odmowa, bez modelu i bez zapisu).`);
if (BAD_DATA) console.log(`Test: zdarzenie BEZ pola type – oczekiwany status 400 (złe dane, bez modelu i bez zapisu).`);
console.log(`Wysyłam zdarzenie ${payload.type ?? "(bez type)"} (${payload.event_id}) na ${URL_WEBHOOK} (sekret nie jest wypisywany)…`);
let response;
try {
  response = await fetch(URL_WEBHOOK, {
    method: "POST",
    headers: { Authorization: `Bearer ${authSecret}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(90_000),
  });
} catch (error) {
  if (error?.name === "TimeoutError") console.log("❌ Serwer nie odpowiedział w ciągu 90 sekund.");
  else console.log("❌ Serwer nie odpowiada na http://localhost:3000. Uruchom w oknie serwera: npm run dev");
  process.exit(1);
}
console.log(`Status odpowiedzi: ${response.status}`);
let body;
try {
  body = await response.json();
} catch {
  console.log("❌ Odpowiedź nie jest w formacie JSON.");
  process.exit(1);
}
if (body?.podsumowanie) console.log(`Podsumowanie: ${body.podsumowanie}`);
if (body?.ok && body.powtorka) {
  console.log(`ℹ️ ${body.komunikat}`);
  console.log("Model nie był wywołany i nie powstał nowy wpis.");
} else if (body?.ok && (BAD_SECRET || BAD_DATA)) {
  console.log("❌ Test się nie udał: odpowiedź 200, a powinna być odmowa.");
  process.exit(1);
} else if (body?.ok) {
  console.log(`✅ Reakcja zapisana (id ${body.id}):\n`);
  console.log(body.content);
} else if ((BAD_SECRET && response.status === 401) || (BAD_DATA && response.status === 400)) {
  console.log(`✅ Odrzucone zgodnie z oczekiwaniem: ${body?.komunikat ?? ""}`);
  console.log("Nic nie zapisano i model nie był wywołany.");
} else {
  console.log(`❌ ${body?.komunikat ?? "Nieznany błąd."}`);
  process.exit(1);
}
