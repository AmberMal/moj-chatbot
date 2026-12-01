// Lekcja 9, Warsztat 3: npm run webhook:test – wysyła zdarzenie testowe na http://localhost:3000/api/webhook
// z sekretem WEBHOOK_SECRET z .env.local (wbudowane process.loadEnvFile). Sekretu NIE wypisuje – jest tylko w nagłówku.
import { fileURLToPath } from "node:url";

const URL_WEBHOOK = "http://localhost:3000/api/webhook";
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

console.log(`Wysyłam zdarzenie ${EVENT.type} (${EVENT.event_id}) na ${URL_WEBHOOK} (sekret z .env.local, nie wypisuję go)…`);
let response;
try {
  response = await fetch(URL_WEBHOOK, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify(EVENT),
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
if (body?.ok) {
  console.log(`✅ Reakcja zapisana (id ${body.id}):\n`);
  console.log(body.content);
} else {
  console.log(`❌ ${body?.komunikat ?? "Nieznany błąd."}`);
  process.exit(1);
}
