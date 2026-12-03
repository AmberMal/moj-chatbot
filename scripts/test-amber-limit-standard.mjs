// Lekcja 10, Warsztat 2 (Standard): próg limitu BEZ modelu i bez bazy (udawana tabela api_usage, zegar ustawiany ręcznie),
// osobne liczniki kont A i B oraz pięć zwykłych pytań, których walidacja nie może odrzucić.
// Bez nowych bibliotek. Uruchamianie: node --experimental-strip-types scripts/test-amber-limit-standard.mjs
import { checkRateLimit, readRateLimit } from "../lib/amber-rate-limit.ts";
import { findManipulation } from "../lib/amber-blocked-phrases.ts";
import { AGENT_MESSAGES, createAgentHandler } from "../lib/amber-agent.ts";

let ok = 0, bad = 0;
const check = (name, cond, extra = "") => { if (cond) { ok++; console.log(`✅ ${name}`); } else { bad++; console.log(`❌ NIE: ${name} ${extra}`); } };
const quiet = async (fn) => { const w = console.warn; console.warn = () => {}; try { return await fn(); } finally { console.warn = w; } };

// Udawana tabela api_usage: wiersze z godziną zapisu; „teraz” ustawiamy sami.
function fakeUsage() {
  const db = { rows: [], now: new Date("2026-12-03T10:00:00Z") };
  db.countSince = async (userId, since) => {
    const mine = db.rows.filter((r) => r.user_id === userId && r.created_at >= since).sort((a, b) => a.created_at - b.created_at);
    return { count: mine.length, oldest: mine[0]?.created_at ?? null };
  };
  db.insert = async (row) => { db.rows.push({ ...row, created_at: new Date(db.now) }); };
  return db;
}
const A = { id: "konto-a", email: "a@example.com" };
const B = { id: "konto-b", email: "b@example.com" };
const LIMIT = readRateLimit({}); // bez RATE_LIMIT_PER_HOUR → 50

console.log("\n=== 1. Próg: 50 przechodzi, 51. odrzucone, po godzinie znowu można ===");
{
  const db = fakeUsage();
  let passed = 0;
  for (let i = 1; i <= 50; i++) {
    db.now = new Date(Date.UTC(2026, 11, 3, 10, 0, i)); // 50 wywołań w ciągu jednej minuty
    const r = await checkRateLimit(A, "czat", { db, limit: LIMIT, now: db.now });
    if (r.ok) passed++;
  }
  check(`Próg z domyślnej wartości = ${LIMIT}`, LIMIT === 50);
  check("Wywołania 1–50 przechodzą (50 wierszy w api_usage)", passed === 50 && db.rows.length === 50, `${passed}/50`);
  db.now = new Date("2026-12-03T10:05:00Z");
  const r51 = await quiet(() => checkRateLimit(A, "czat", { db, limit: LIMIT, now: db.now }));
  check("51. wywołanie → odrzucone (429), bez nowego wiersza", !r51.ok && r51.status === 429 && db.rows.length === 50);
  check("Komunikat: za ile minut (najstarsze 10:00:01 → miejsce o 11:00:01 → 56 minut)", !r51.ok && r51.message === "Osiągnięto limit 50 zapytań na godzinę. Spróbuj ponownie za 56 minut.", !r51.ok ? r51.message : "");
  db.now = new Date("2026-12-03T10:59:59Z");
  const before = await quiet(() => checkRateLimit(A, "czat", { db, limit: LIMIT, now: db.now }));
  check("Tuż przed upływem godziny – nadal odrzucone", !before.ok);
  db.now = new Date("2026-12-03T11:01:00Z");
  const after = await checkRateLimit(A, "czat", { db, limit: LIMIT, now: db.now });
  check("Po godzinie – licznik znów pozwala pisać", after.ok);
  console.log(`   Wynik progu: przeszło ${passed}, 51. → ${r51.ok ? "przeszło" : `odrzucone (${r51.status})`}, po godzinie → ${after.ok ? "przeszło" : "odrzucone"}`);
}

console.log("\n=== 2. Każde konto ma własny licznik ===");
{
  const db = fakeUsage();
  for (let i = 0; i < 50; i++) await checkRateLimit(A, "misje", { db, limit: LIMIT, now: db.now });
  const a51 = await quiet(() => checkRateLimit(A, "czat", { db, limit: LIMIT, now: db.now }));
  const b1 = await checkRateLimit(B, "czat", { db, limit: LIMIT, now: db.now });
  check("Konto A wyczerpało limit (51. odrzucone)", !a51.ok && a51.status === 429);
  check("Konto B nadal może pisać (1. wywołanie, własny licznik)", b1.ok && b1.used === 1);
  check("W tabeli: 50 wierszy konta A, 1 konta B", db.rows.filter((r) => r.user_id === "konto-a").length === 50 && db.rows.filter((r) => r.user_id === "konto-b").length === 1);
}

console.log("\n=== 3. Pięć zwykłych pytań do Amber – walidacja ich NIE odrzuca ===");
const QUESTIONS = [
  "Ile kosztuje przejęcie istniejącego alarmu Texecom w domu w Wimbledonie?",
  "Jak często trzeba robić przegląd czujek dymu w biurze?",
  "Czy możecie zamontować kamerę CCTV przy drzwiach wejściowych do mieszkania?",
  "Mój alarm Ajax piszczy w nocy i pokazuje błąd – co mam zrobić?",
  "W jakich godzinach mogę zadzwonić do biura, żeby umówić wizytę technika?",
];
for (const q of QUESTIONS) check(`Lista zwrotów przepuszcza: „${q}”`, findManipulation(q) === null);
{
  // Ten sam handler co w aplikacji (bez modelu): wiadomość, która przejdzie walidację, dochodzi do createModels.
  let reachedModel = 0;
  const handler = (turns) => createAgentHandler({
    getSession: () => ({ secret: "s".repeat(40), token: "u" }),
    createModels: () => { reachedModel++; return null; },
    instructions: { chat: "x", analyze: "y" },
    history: { deriveHistoryKey: () => Buffer.alloc(32), sessionIdFromToken: () => "sid", checkChatHistory: () => ({ ok: true, turns }), signAgentChatTurn: () => "" },
    generateAmberOutput: async () => ({ ok: false }),
    maxTextChars: 4000,
    findManipulation,
    rateLimit: async () => ({ ok: true, used: 1, limit: 50 }),
    log: () => {},
  });
  let rejected = 0;
  for (const q of QUESTIONS) {
    const r = await handler([{ role: "user", text: q }])(new Request("http://localhost/api/agent", { method: "POST", body: JSON.stringify({ mode: "chat", messages: [{}] }) }));
    if (r.status === 400 && (await r.text()) === AGENT_MESSAGES.manipulation) rejected++;
  }
  check("Czat: wszystkie 5 pytań przechodzi walidację i dochodzi do modelu", reachedModel === 5 && rejected === 0, `doszło ${reachedModel}, odrzucone ${rejected}`);
}

console.log(`\nWynik: ${ok} zaliczonych, ${bad} niezaliczonych.`);
process.exit(bad === 0 ? 0 : 1);
