// Lekcja 10, Warsztat 2 (warstwa 3): limit zapytań – licznik api_usage (udawana tabela), odmowa 429/503,
// kolejność „najpierw logowanie, potem limit, potem walidacja i model” w czacie, misjach, triage i bazie wiedzy.
// Uruchamianie: node --experimental-strip-types scripts/test-amber-rate-limit.mjs
import { readFileSync } from "node:fs";
import {
  DEFAULT_RATE_LIMIT_PER_HOUR, RATE_LIMIT_MESSAGES, checkRateLimit, rateLimitResponse, rateLimitUserFrom, readRateLimit,
} from "../lib/amber-rate-limit.ts";
import { createMissionHandler } from "../lib/amber-missions.ts";
import { createTriageHandler } from "../lib/amber-triage.ts";
import { createUploadApi } from "../lib/amber-knowledge.ts";
import { createAgentHandler } from "../lib/amber-agent.ts";

let ok = 0, bad = 0;
const check = (name, cond, extra = "") => { if (cond) { ok++; console.log(`✅ ${name}`); } else { bad++; console.log(`❌ NIE: ${name} ${extra}`); } };
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };

// Udawana tabela api_usage (wszystkie konta razem – filtr po user_id jak w prawdziwym zapytaniu).
function fakeUsageDb(rows = []) {
  const db = { rows, failRead: false, failWrite: false };
  db.countSince = async (userId, since) => {
    if (db.failRead) throw new Error("brak połączenia");
    const mine = db.rows.filter((r) => r.user_id === userId && r.created_at >= since).sort((a, b) => a.created_at - b.created_at);
    return { count: mine.length, oldest: mine[0]?.created_at ?? null };
  };
  db.insert = async (row) => {
    if (db.failWrite) throw new Error("zapis nie działa");
    db.rows.push({ ...row, created_at: db.now ?? new Date() });
  };
  return db;
}
const NOW = new Date("2026-12-03T18:00:00Z");
const A = { id: "user-a", email: "a@example.com" };
const B = { id: "user-b", email: "b@example.com" };

console.log("\n=== 1. Próg ze zmiennej RATE_LIMIT_PER_HOUR ===");
check("Brak zmiennej → 50", readRateLimit({}) === 50 && DEFAULT_RATE_LIMIT_PER_HOUR === 50);
check("RATE_LIMIT_PER_HOUR=3 → 3", readRateLimit({ RATE_LIMIT_PER_HOUR: "3" }) === 3);
check("Zła wartość (abc, 0, -5, 2.5) → 50", ["abc", "0", "-5", "2.5", ""].every((v) => readRateLimit({ RATE_LIMIT_PER_HOUR: v }) === 50));

console.log("\n=== 2. Licznik: każde wywołanie w granicach limitu = nowy wiersz ===");
{
  const db = fakeUsageDb(); db.now = NOW;
  const results = [];
  for (let i = 0; i < 3; i++) results.push(await checkRateLimit(A, "czat", { db, limit: 3, now: NOW }));
  check("3 wywołania przy limicie 3 → przyjęte", results.every((r) => r.ok) && results[2].used === 3);
  check("Każde przyjęte = jeden wiersz (user_id, e-mail, endpoint)", db.rows.length === 3 && db.rows.every((r) => r.user_id === "user-a" && r.user_email === "a@example.com" && r.endpoint === "czat"));
  check("Wiersz bez tokenów i bez treści wiadomości (tylko user_id, user_email, endpoint, model)", JSON.stringify(Object.keys(db.rows[0]).filter((k) => k !== "created_at").sort()) === '["endpoint","model","user_email","user_id"]');
  const fourth = await quiet(() => checkRateLimit(A, "misje", { db, limit: 3, now: NOW }));
  check("4. wywołanie → 429 i BEZ nowego wiersza", !fourth.ok && fourth.status === 429 && db.rows.length === 3);
  check("Komunikat: limit i za ile minut", !fourth.ok && fourth.message === RATE_LIMIT_MESSAGES.tooMany(3, 60) && /za 60 minut\./.test(fourth.message), !fourth.ok ? fourth.message : "");
  check("Licznik wspólny: odmowa także w innym miejscu (misje po czacie)", !fourth.ok);
  const other = await checkRateLimit(B, "czat", { db, limit: 3, now: NOW });
  check("Konto B ma własny licznik", other.ok && other.used === 1);
}
{
  const db = fakeUsageDb([
    { user_id: "user-a", created_at: new Date("2026-12-03T17:10:00Z") },
    { user_id: "user-a", created_at: new Date("2026-12-03T17:30:00Z") },
  ]);
  const r = await quiet(() => checkRateLimit(A, "czat", { db, limit: 2, now: NOW }));
  check("Za ile minut: najstarszy wiersz 17:10 → miejsce o 18:10 → 10 minut", !r.ok && r.retryMinutes === 10 && /za 10 minut\./.test(r.message), !r.ok ? r.message : "");
  const old = fakeUsageDb([{ user_id: "user-a", created_at: new Date("2026-12-03T16:59:00Z") }, { user_id: "user-a", created_at: new Date("2026-12-03T16:30:00Z") }]);
  const r2 = await checkRateLimit(A, "czat", { db: old, limit: 2, now: NOW });
  check("Wiersze starsze niż 60 minut się nie liczą", r2.ok && r2.used === 1);
  check("Odmiana: 1 minutę, 2 minuty, 5 minut, 22 minuty, 12 minut", RATE_LIMIT_MESSAGES.tooMany(5, 1).endsWith("za 1 minutę.") && RATE_LIMIT_MESSAGES.tooMany(5, 2).endsWith("za 2 minuty.") && RATE_LIMIT_MESSAGES.tooMany(5, 5).endsWith("za 5 minut.") && RATE_LIMIT_MESSAGES.tooMany(5, 22).endsWith("za 22 minuty.") && RATE_LIMIT_MESSAGES.tooMany(5, 12).endsWith("za 12 minut."));
}

console.log("\n=== 3. Licznika nie da się odczytać → odmowa (nie przepuszczamy bez limitu) ===");
{
  const r1 = await quiet(() => checkRateLimit(A, "czat", { db: null }));
  check("Brak połączenia z bazą → 503 i komunikat", !r1.ok && r1.status === 503 && r1.message === RATE_LIMIT_MESSAGES.unavailable);
  const db = fakeUsageDb(); db.failRead = true;
  const r2 = await quiet(() => checkRateLimit(A, "czat", { db }));
  check("Błąd odczytu → 503", !r2.ok && r2.status === 503);
  const db2 = fakeUsageDb(); db2.failWrite = true;
  const r3 = await quiet(() => checkRateLimit(A, "czat", { db: db2 }));
  check("Błąd zapisu wiersza → 503 (bez zapisu nie liczymy, więc odmawiamy)", !r3.ok && r3.status === 503);
  const r4 = await quiet(() => checkRateLimit(null, "czat", { db: fakeUsageDb() }));
  check("Brak osoby → odmowa", !r4.ok);
}

console.log("\n=== 4. Sesja → użytkownik limitu, odpowiedź z odmową ===");
check("getApiSession ({ token, email }) → { id, email }", JSON.stringify(rateLimitUserFrom({ secret: "s", token: "u1", email: "x@y.z" })) === '{"id":"u1","email":"x@y.z"}');
check("getCurrentUser ({ id, email }) → { id, email }", rateLimitUserFrom({ id: "u2", email: "q@w.e", name: null })?.id === "u2");
check("Brak sesji → null", rateLimitUserFrom(null) === null && rateLimitUserFrom({}) === null);
{
  const res = rateLimitResponse({ ok: false, status: 429, message: "Limit.", retryMinutes: 3 });
  check("Odpowiedź JSON: 429, { komunikat }, Retry-After w sekundach", res.status === 429 && (await res.json()).komunikat === "Limit." && res.headers.get("Retry-After") === "180");
  const t = rateLimitResponse({ ok: false, status: 503, message: "Brak licznika." }, "text");
  check("Odpowiedź tekstowa (czat)", t.status === 503 && (await t.text()) === "Brak licznika.");
}

console.log("\n=== 5. Endpointy: najpierw logowanie, potem limit, potem walidacja i model ===");
const REFUSE = async () => ({ ok: false, status: 429, message: "Osiągnięto limit 50 zapytań na godzinę. Spróbuj ponownie za 7 minut." });
const post = (url, body) => new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
{
  let model = 0, limit = 0;
  const h = (extra) => createMissionHandler({ getSession: () => ({ token: "u" }), stepLimit: 6, createModel: () => { model++; return {}; }, createSearchTool: () => null, run: async () => { model++; return { ok: false }; }, rateLimit: async (...a) => { limit++; return REFUSE(...a); }, log: () => {}, ...extra });
  const r = await h()(post("http://localhost/api/missions", { misja: "nie-ma-takiej", pola: {} }));
  check("Misje: ponad limit → 429 z komunikatem, PRZED walidacją (nawet zła misja) i bez modelu", r.status === 429 && /za 7 minut/.test((await r.json()).komunikat) && model === 0 && limit === 1);
  limit = 0;
  const r2 = await h({ getSession: () => null })(post("http://localhost/api/missions", { misja: "raport", pola: { temat: "x" } }));
  check("Misje: bez sesji → 401, limit NIE sprawdzany", r2.status === 401 && limit === 0);
}
{
  let model = 0;
  const h = createTriageHandler({ getSession: () => ({ token: "u" }), createModel: () => { model++; return {}; }, rateLimit: REFUSE, log: () => {} });
  const r = await h(post("http://localhost/api/triage", { tekst: "" }));
  check("Triage: ponad limit → 429 przed walidacją i bez modelu", r.status === 429 && model === 0 && /limit/.test((await r.json()).komunikat));
}
{
  let store = 0;
  const api = createUploadApi({ getSession: () => ({ token: "u" }), getStore: () => { store++; return null; }, rateLimit: REFUSE });
  const r = await api.POST(post("http://localhost/api/upload", { tytul: "", tresc: "" }));
  check("Baza wiedzy (dodawanie): ponad limit → 429 przed walidacją i bez embeddingów", r.status === 429 && store === 0);
  let limited = 0;
  const api2 = createUploadApi({ getSession: () => ({ token: "u" }), getStore: () => null, rateLimit: async () => { limited++; return REFUSE(); } });
  await api2.GET(new Request("http://localhost/api/upload"));
  check("Baza wiedzy: lista dokumentów (GET) nie zużywa limitu", limited === 0);
}
{
  let models = 0, endpoints = [];
  const deps = (extra = {}) => ({
    getSession: () => ({ secret: "s".repeat(40), token: "u" }),
    createModels: () => { models++; return null; },
    instructions: { chat: "x", analyze: "y" },
    history: { deriveHistoryKey: () => { throw new Error("historia przed limitem!"); }, sessionIdFromToken: () => "sid", checkChatHistory: () => { throw new Error("walidacja przed limitem!"); }, signAgentChatTurn: () => "" },
    generateAmberOutput: async () => { models++; return { ok: false }; },
    maxTextChars: 4000,
    rateLimit: async (session, endpoint) => { endpoints.push(endpoint); return REFUSE(); },
    log: () => {},
    ...extra,
  });
  const r = await createAgentHandler(deps())(post("http://localhost/api/agent", { mode: "chat", messages: [] }));
  check("Czat: ponad limit → 429 (tekst dla okna czatu), PRZED kontrolą historii i bez modelu", r.status === 429 && /za 7 minut/.test(await r.text()) && models === 0 && endpoints[0] === "czat");
  const r2 = await createAgentHandler(deps())(post("http://localhost/api/agent", { mode: "analyze", text: "" }));
  check("Analiza: ponad limit → 429 przed walidacją tekstu (nawet pusty tekst)", r2.status === 429 && endpoints[1] === "analiza" && models === 0);
  endpoints = [];
  const r3 = await createAgentHandler(deps({ getSession: () => null }))(post("http://localhost/api/agent", { mode: "chat", messages: [] }));
  check("Czat: bez sesji → 401, limit NIE sprawdzany", r3.status === 401 && endpoints.length === 0);
}

console.log("\n=== 6. Połączenie w aplikacji (pliki) ===");
{
  const routes = {
    "app/api/agent/route.ts": /rateLimit: \(session, endpoint\) => rateLimitFor\(endpoint\)\(session\)/,
    "app/api/missions/route.ts": /rateLimit: rateLimitFor\("misje"\)/,
    "app/api/triage/route.ts": /rateLimit: rateLimitFor\("triage"\)/,
    "app/api/upload/route.ts": /rateLimit: rateLimitFor\("baza-wiedzy"\)/,
    "app/api/dashboard/route.ts": /rateLimit: \(\) => rateLimitFor\("dashboard"\)\(user\)/,
  };
  for (const [file, re] of Object.entries(routes)) check(`${file}: wspólny limit podłączony`, re.test(read(file)));
  const agentRoute = read("app/api/agent/route.ts");
  check("Obraz z narzędzia agenta liczy się osobno („obraz”)", /beforeGenerate: async \(\) => \{\s*const limit = await rateLimitFor\("obraz"\)\(session\);/.test(agentRoute));
  const img = read("lib/amber-image.ts");
  check("Narzędzie obrazu: odmowa limitu → bez wywołania modelu obrazów", /const refused = beforeGenerate \? await beforeGenerate\(\) : null;\s*if \(refused\) return \{ ok: false, error: refused \};\s*const result = await generateAmberImage/.test(img));
  check("Cron i webhook BEZ limitu zapytań (chroni je sekret)", !/rateLimit/.test(read("app/api/cron/morning/route.ts")) && !/rateLimit/.test(read("app/api/webhook/route.ts")));
  const sb = read("lib/supabase.ts");
  check("Licznik: klucz secret (getSupabase) tylko w rateLimitFor, po sesji", /export function rateLimitFor\(endpoint: RateLimitEndpoint\) \{\s*return \(session: unknown\)[^]*getSupabase\(\)/.test(sb));
  check("lib/amber-rate-limit.ts sam nie łączy się z bazą (bez getSupabase)", !/getSupabase/.test(read("lib/amber-rate-limit.ts")));
  check("AGENTS.md: wyjątek api_usage (klucz secret, RLS bez polityk)", /api_usage[^\n]*klucza secret/.test(read("AGENTS.md")));
  const ex = read(".env.example");
  check(".env.example: same nazwy ADMIN_EMAILS, RATE_LIMIT_PER_HOUR, DAILY_TOKEN_LIMIT (bez wartości)", /^ADMIN_EMAILS=$/m.test(ex) && /^RATE_LIMIT_PER_HOUR=$/m.test(ex) && /^DAILY_TOKEN_LIMIT=$/m.test(ex));
}

console.log(`\nWynik: ${ok} zaliczonych, ${bad} niezaliczonych.`);
process.exit(bad === 0 ? 0 : 1);
