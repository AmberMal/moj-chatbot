// Lekcja 9: npm run briefing:test – wywołuje GET /api/cron/morning na http://localhost:3000
// npm run briefing:prod – to samo na adresie aplikacji z APP_URL w .env.local (Vercel).
// Sekret CRON_SECRET z .env.local (wbudowane process.loadEnvFile, bez bibliotek) – tylko w nagłówku, NIE wypisuje go.
import { fileURLToPath } from "node:url";

const PROD = process.argv.includes("--prod");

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

let base = "http://localhost:3000";
if (PROD) {
  const appUrl = (process.env.APP_URL ?? "").trim().replace(/\/+$/, "");
  if (!/^https:\/\/[^\s/?#]+$/i.test(appUrl)) {
    console.log("❌ W pliku .env.local brakuje APP_URL (adres aplikacji na Vercel, np. APP_URL=https://twoja-aplikacja.vercel.app).");
    process.exit(1);
  }
  base = appUrl;
}
const URL_BRIEFING = `${base}/api/cron/morning`;

console.log(`Wywołuję ${URL_BRIEFING} (sekret z .env.local, nie wypisuję go)… To może potrwać do minuty.`);
let response;
try {
  response = await fetch(URL_BRIEFING, { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(90_000) });
} catch (error) {
  if (error?.name === "TimeoutError") console.log("❌ Serwer nie odpowiedział w ciągu 90 sekund.");
  else if (PROD) console.log(`❌ Aplikacja nie odpowiada na ${base}. Sprawdź APP_URL i czy wdrożenie na Vercel się zakończyło.`);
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
if (body?.ok && body.juzJest) {
  console.log(`ℹ️ ${body.komunikat}`);
} else if (body?.ok) {
  const icon = body.status === "ok" ? "✅" : "⚠️";
  console.log(`${icon} Briefing zapisany (id ${body.id}, w bazie UTC: ${body.created_at}), status: ${body.status}, wyzwalacz: ${body.trigger_type}\n`);
  console.log(body.content);
} else {
  if (body?.status) console.log(`Status briefingu: ${body.status} (zapisany wiersz id ${body.id})`);
  console.log(`❌ ${body?.komunikat ?? "Nieznany błąd."}`);
  process.exit(1);
}
