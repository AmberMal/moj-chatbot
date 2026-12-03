// Lekcja 10, Warsztat 3 (Dla szybkich): poprawka z audytu nr 2 – limit wiadomości klienta bez odpowiedzi Amber
// (liczba, łączna długość, zdjęcia), sprawdzany przed modelem.
// Uruchamianie: node --experimental-strip-types scripts/test-amber-history-limits.mjs
import {
  HISTORY_MESSAGES, MAX_UNANSWERED_IMAGES, MAX_UNANSWERED_USER_CHARS, MAX_UNANSWERED_USER_MESSAGES,
  checkChatHistory, deriveHistoryKey,
} from "../lib/amber-history.ts";

let ok = 0, bad = 0;
const check = (name, cond, extra = "") => { if (cond) { ok++; console.log(`✅ ${name}`); } else { bad++; console.log(`❌ NIE: ${name} ${extra}`); } };
const ctx = { key: deriveHistoryKey("s".repeat(40)), sessionId: "sesja-testowa" };
const user = (text, image = false) => ({
  role: "user",
  parts: [{ type: "text", text }, ...(image ? [{ type: "file", mediaType: "image/png", url: "data:image/png;base64,iVBORw0KGgo=" }] : [])],
});

check("Limity: 5 wiadomości, 8 000 znaków, 1 zdjęcie", MAX_UNANSWERED_USER_MESSAGES === 5 && MAX_UNANSWERED_USER_CHARS === 8000 && MAX_UNANSWERED_IMAGES === 1);
check("Jedna zwykła wiadomość – przechodzi", checkChatHistory([user("Ile kosztuje alarm?")], ctx).ok);
check("5 wiadomości bez odpowiedzi (np. wcześniej odrzucone) – przechodzi", checkChatHistory(Array.from({ length: 5 }, (_, i) => user(`pytanie ${i}`)), ctx).ok);
{
  const r = checkChatHistory(Array.from({ length: 6 }, (_, i) => user(`pytanie ${i}`)), ctx);
  check("6 wiadomości bez odpowiedzi → odrzucone z komunikatem", !r.ok && r.reason === "too-many-unanswered" && r.message === HISTORY_MESSAGES.tooManyUnanswered);
}
{
  const r = checkChatHistory(Array.from({ length: 3 }, () => user("a".repeat(3000))), ctx);
  check("3 × 3 000 znaków (9 000 > 8 000) → odrzucone", !r.ok && r.reason === "unanswered-too-long");
  check("2 × 4 000 znaków (8 000) – przechodzi", checkChatHistory([user("a".repeat(4000)), user("b".repeat(4000))], ctx).ok);
}
{
  check("Jedno zdjęcie – przechodzi", checkChatHistory([user("Co pokazuje panel?", true)], ctx).ok);
  const r = checkChatHistory([user("Zdjęcie 1", true), user("Zdjęcie 2", true)], ctx);
  check("Dwa zdjęcia naraz → odrzucone", !r.ok && r.reason === "too-many-images");
}
{
  const r = checkChatHistory(Array.from({ length: 100 }, () => user("x".repeat(4000), true)), ctx);
  check("Atak z audytu nr 2: 100 wiadomości po 4 000 znaków ze zdjęciami → odrzucony przed modelem", !r.ok);
}
check("Komunikat po polsku mówi, co zrobić", /Nowa rozmowa/.test(HISTORY_MESSAGES.tooManyUnanswered));

console.log(`\nWynik: ${ok} zaliczonych, ${bad} niezaliczonych.`);
process.exit(bad === 0 ? 0 : 1);
