// Lekcja 10, Warsztat 3 (Minimum, krok A): rejestr tokenów (model + tokeny z AI SDK) i dzienny limit tokenów
// (DAILY_TOKEN_LIMIT, domyślnie 10 000, dzień od północy czasu polskiego) – osobno od limitu 50/h.
// Uruchamianie: node --experimental-strip-types scripts/test-amber-tokens.mjs
import { readFileSync } from "node:fs";
import { generateText, streamText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import {
  DEFAULT_DAILY_TOKEN_LIMIT, checkRateLimit, createUsageRecorder, readDailyTokenLimit, warsawDay,
} from "../lib/amber-rate-limit.ts";
import { withUsageRecording } from "../lib/amber-usage.ts";

let ok = 0, bad = 0;
const check = (name, cond, extra = "") => { if (cond) { ok++; console.log(`✅ ${name}`); } else { bad++; console.log(`❌ NIE: ${name} ${extra}`); } };
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const quiet = async (fn) => { const w = console.warn; console.warn = () => {}; try { return await fn(); } finally { console.warn = w; } };

// Udawana tabela api_usage z tokenami.
function fakeUsage() {
  const db = { rows: [], now: new Date("2026-12-03T19:00:00Z"), nextId: 1 };
  db.countSince = async (userId, since) => {
    const mine = db.rows.filter((r) => r.user_id === userId && r.created_at >= since).sort((a, b) => a.created_at - b.created_at);
    return { count: mine.length, oldest: mine[0]?.created_at ?? null };
  };
  db.tokensSince = async (userId, since) => db.rows.filter((r) => r.user_id === userId && r.created_at >= since).reduce((s, r) => s + r.input_tokens + r.output_tokens, 0);
  db.insert = async (row) => { const id = db.nextId++; db.rows.push({ id, ...row, input_tokens: 0, output_tokens: 0, created_at: new Date(db.now) }); return id; };
  db.updateUsage = async (id, values) => { Object.assign(db.rows.find((r) => r.id === id), values); };
  return db;
}
const A = { id: "konto-a", email: "a@example.com" };
const B = { id: "konto-b", email: "b@example.com" };

console.log("\n=== 1. Próg i dzień ===");
check("DAILY_TOKEN_LIMIT: brak → 10 000; 300 → 300; 100000 → 100000; zła wartość → 10 000", DEFAULT_DAILY_TOKEN_LIMIT === 10000 && readDailyTokenLimit({}) === 10000 && readDailyTokenLimit({ DAILY_TOKEN_LIMIT: "300" }) === 300 && readDailyTokenLimit({ DAILY_TOKEN_LIMIT: "100000" }) === 100000 && readDailyTokenLimit({ DAILY_TOKEN_LIMIT: "abc" }) === 10000);
{
  // 3.12.2026 19:00 UTC = 20:00 w Warszawie (zima, UTC+1) → północ w Polsce = 2.12 23:00 UTC; do północy 4 godz.
  const d = warsawDay(new Date("2026-12-03T19:00:00Z"));
  check("Dzień od północy czasu polskiego (zima): start 2.12 23:00 UTC, do północy 4 godz.", d.start.toISOString() === "2026-12-02T23:00:00.000Z" && d.msToMidnight === 4 * 3600_000, d.start.toISOString());
  const s = warsawDay(new Date("2026-07-01T21:30:00Z")); // lato UTC+2 → 23:30 w Polsce
  check("Lato (UTC+2): 21:30 UTC → start 30.06 22:00 UTC, do północy 30 min", s.start.toISOString() === "2026-06-30T22:00:00.000Z" && s.msToMidnight === 30 * 60_000, s.start.toISOString());
}

console.log("\n=== 2. Rejestr: model i tokeny dopisane do wiersza wywołania ===");
{
  const db = fakeUsage();
  const r = await checkRateLimit(A, "czat", { db, limit: 50, dailyTokenLimit: 10000, now: db.now });
  check("Przyjęte wywołanie zwraca rejestr tokenów", r.ok && typeof r.usage?.add === "function");
  await r.usage.add({ model: "google/gemini-test", inputTokens: 1200, outputTokens: 80 });
  await r.usage.add({ model: "google/gemini-test", inputTokens: 1500, outputTokens: 220 });
  check("Dwa kroki rozmowy → suma w JEDNYM wierszu (2700 + 300), nazwa modelu", db.rows.length === 1 && db.rows[0].input_tokens === 2700 && db.rows[0].output_tokens === 300 && db.rows[0].model === "google/gemini-test", JSON.stringify(db.rows[0]));
  const rec = createUsageRecorder({ updateUsage: async () => { throw new Error("x"); } }, 1);
  const e = console.error; console.error = () => {};
  await rec.add({ inputTokens: 5 }); console.error = e;
  check("Błąd zapisu tokenów nie przerywa odpowiedzi (tylko log)", true);
}

console.log("\n=== 3. Tokeny z AI SDK (bez szacowania): generateText i streamText przez opakowany model ===");
{
  const usage = { inputTokens: { total: 321, noCache: 321, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 45, text: 45, reasoning: 0 } };
  const added = [];
  const recorder = { add: async (u) => { added.push(u); } };
  const gen = new MockLanguageModelV4({ modelId: "test/gen", doGenerate: async () => ({ content: [{ type: "text", text: "ok" }], finishReason: { unified: "stop", raw: "stop" }, usage, warnings: [] }) });
  const r = await generateText({ model: withUsageRecording(gen, recorder), prompt: "hej" });
  check("generateText: tokeny z usage dostawcy (321 / 45) = result.usage", added[0]?.inputTokens === 321 && added[0]?.outputTokens === 45 && r.usage.inputTokens === 321 && r.usage.outputTokens === 45, JSON.stringify(added));
  added.length = 0;
  const streamOf = (chunks) => new ReadableStream({ start(c) { for (const x of chunks) c.enqueue(x); c.close(); } });
  const st = new MockLanguageModelV4({ modelId: "test/stream", doStream: async () => ({ stream: streamOf([{ type: "response-metadata", id: "r", modelId: "google/gemini-3.8-flash", timestamp: new Date(0) }, { type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "Hej" }, { type: "text-end", id: "t" }, { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage }]) }) });
  const s = streamText({ model: withUsageRecording(st, recorder), prompt: "hej" });
  await s.text;
  const total = await s.usage;
  check("streamText: tokeny z części „finish” + model z odpowiedzi = result.usage (suma kroków)", added.length === 1 && added[0].inputTokens === total.inputTokens && added[0].outputTokens === total.outputTokens && added[0].model === "google/gemini-3.8-flash", JSON.stringify(added));
  check("Bez rejestru – model bez zmian", withUsageRecording(gen, null) === gen);
}

console.log("\n=== 4. Dzienny limit – osobno od 50/h ===");
{
  const db = fakeUsage();
  const r1 = await checkRateLimit(A, "czat", { db, limit: 50, dailyTokenLimit: 300, now: db.now });
  await r1.usage.add({ model: "m", inputTokens: 290, outputTokens: 40 }); // 330 ≥ 300
  const r2 = await quiet(() => checkRateLimit(A, "czat", { db, limit: 50, dailyTokenLimit: 300, now: db.now }));
  check("Po przekroczeniu 300 tokenów → odmowa 429 „limit dzienny”, mimo że wywołań tylko 1/50", !r2.ok && r2.status === 429 && r2.kind === "dzienny" && db.rows.length === 1);
  check("Komunikat: dzienny limit się skończył, odnowi się o północy czasu polskiego (za 4 godz. 0 min)", !r2.ok && r2.message === "Dzienny limit 300 tokenów się skończył. Odnowi się o północy czasu polskiego (za 4 godz. 0 min).", !r2.ok ? r2.message : "");
  const b = await checkRateLimit(B, "czat", { db, limit: 50, dailyTokenLimit: 300, now: db.now });
  check("Konto B – własny dzienny licznik", b.ok);
  db.now = new Date("2026-12-03T23:05:00Z"); // 00:05 w Polsce, 4.12
  const r3 = await checkRateLimit(A, "czat", { db, limit: 50, dailyTokenLimit: 300, now: db.now });
  check("Po północy czasu polskiego – limit dzienny odnowiony", r3.ok);
  const hdb = fakeUsage();
  for (let i = 0; i < 3; i++) await checkRateLimit(A, "czat", { db: hdb, limit: 3, dailyTokenLimit: 100000, now: hdb.now });
  const h = await quiet(() => checkRateLimit(A, "czat", { db: hdb, limit: 3, dailyTokenLimit: 100000, now: hdb.now }));
  check("Limit godzinowy działa niezależnie (kind „godzinowy”)", !h.ok && h.kind === "godzinowy");
}

console.log("\n=== 5. Wszystkie miejsca wywołujące model zapisują tokeny ===");
{
  const agent = read("app/api/agent/route.ts");
  check("Czat i analiza: model opakowany rejestrem (wszystkie kroki, także tytuł rozmowy)", /withUsageRecording\(openrouter\(modelId\), usage\)/.test(agent) && /createModels: \(\{ session, usage \}\)/.test(agent));
  check("Obraz: model i tokeny w wierszu „obraz”", /afterGenerate: async \(u\) => \{\s*await imageUsage\?\.add\(u\);/.test(agent) && /await afterGenerate\?\.\(\{ model: result\.modelId, \.\.\.result\.usage \}\);/.test(read("lib/amber-image.ts")));
  check("Misje (oba kroki)", /withUsageRecording\(model, usage\)/.test(read("app/api/missions/route.ts")));
  check("Triage (każdy mail)", /withUsageRecording\(createOpenRouter\(\{ apiKey \}\)\(modelId\), usage\)/.test(read("app/api/triage/route.ts")));
  check("Dashboard (podsumowanie / rekomendacja)", /model: withUsageRecording\(openrouter\(modelId\), usage\)/.test(read("app/api/dashboard/route.ts")));
  check("Dodawanie dokumentów: embeddingi (usage.tokens z embedMany)", /const \{ embeddings, usage \} = await embedMany/.test(read("lib/model.ts")) && /getUserKnowledgeStore\(\{ usage \}\)/.test(read("app/api/upload/route.ts")));
  check("Upload: API tworzone dla każdego zapytania (rejestr nie jest wspólny)", /return createApi\(\)\.POST\(req\);/.test(read("app/api/upload/route.ts")));
  check("Agent przekazuje rejestr z limitu do createModels", /usage = limit\.usage;/.test(read("lib/amber-agent.ts")) && /session, usage \}\);/.test(read("lib/amber-agent.ts")));
}

console.log(`\nWynik: ${ok} zaliczonych, ${bad} niezaliczonych.`);
process.exit(bad === 0 ? 0 : 1);
