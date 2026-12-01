// Lekcja 9: npm run briefing:test – wywołuje GET /api/cron/morning na http://localhost:3000
// z sekretem CRON_SECRET z .env.local (wbudowane process.loadEnvFile, bez bibliotek). Sekretu NIE wypisuje.
import { fileURLToPath } from "node:url";

const URL_BRIEFING = "http://localhost:3000/api/cron/morning";

try {
  process.loadEnvFile(fileURLToPath(new URL("../.env.local", import.meta.url)));
} catch {
  console.log("❌ Nie mogę wczytać pliku .env.local w folderze projektu.");
  process.exit(1);
}
const secret = process.env.CRON_SECRET;
if (!secret) {
  console.log("❌ W pliku .env.local brakuje zmiennej CRON_SECRET.");
  process.exit(1);
}

console.log(`Wywołuję ${URL_BRIEFING} (sekret z .env.local, nie wypisuję go)… To może potrwać do minuty.`);
let response;
try {
  response = await fetch(URL_BRIEFING, { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(90_000) });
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
if (body?.ok) {
  const icon = body.status === "ok" ? "✅" : "⚠️";
  console.log(`${icon} Briefing zapisany (id ${body.id}, ${body.created_at}), status: ${body.status}\n`);
  console.log(body.content);
} else {
  if (body?.status) console.log(`Status briefingu: ${body.status} (zapisany wiersz id ${body.id})`);
  console.log(`❌ ${body?.komunikat ?? "Nieznany błąd."}`);
  process.exit(1);
}
