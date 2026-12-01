// Lekcja 9: poranny briefing – RSS Google News, sekret automatu (401), linki z RSS, braki źródeł, zapis.
// Uruchamianie: node --experimental-strip-types scripts/test-amber-briefing.mjs
import { readFileSync } from "node:fs";
import { getNews, parseNewsRss, newsRssUrl } from "../lib/amber-tools-api.ts";
import {
  BRIEFING_TOPICS, BRIEFING_CITY, BRIEFING_MESSAGES, isAuthorizedBearer, missingBriefingEnv,
  createBriefing, createCronHandler, buildBriefingContent, briefingDataForModel, stripLinks,
} from "../lib/amber-briefing.ts";

let ok = 0, bad = 0;
const check = (name, cond, extra = "") => { if (cond) { ok++; console.log(`✅ ${name}`); } else { bad++; console.log(`❌ NIE: ${name} ${extra}`); } };
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const rss = (items) => `<?xml version="1.0"?><rss version="2.0"><channel><title>x</title>${items}</channel></rss>`;
const item = (t, s, d, l) => `<item><title>${t} - ${s}</title><link>${l}</link><pubDate>${d}</pubDate><source url="https://x">${s}</source></item>`;
const XML = rss(
  item("Stary &amp; dobry", "Serwis A", "Mon, 23 Nov 2026 10:00:00 GMT", "https://news.google.com/a") +
  item("Najnowszy", "Serwis B", "Tue, 01 Dec 2026 08:00:00 GMT", "https://news.google.com/b") +
  item("Środkowy", "Serwis C", "Fri, 27 Nov 2026 08:00:00 GMT", "https://news.google.com/c") +
  item("Czwarty", "Serwis D", "Wed, 25 Nov 2026 08:00:00 GMT", "https://news.google.com/d") +
  item("Zły link", "Serwis E", "Wed, 25 Nov 2026 08:00:00 GMT", "javascript:alert(1)"),
);
const fakeFetch = (body, status = 200) => async () => new Response(body, { status });

// --- RSS
check("Adres RSS z lekcji: temat zakodowany + when:7d + pl", newsRssUrl("alarmy pożarowe i włamaniowe UK") ===
  "https://news.google.com/rss/search?q=alarmy%20po%C5%BCarowe%20i%20w%C5%82amaniowe%20UK%20when%3A7d&hl=pl&gl=PL&ceid=PL:pl");
const parsed = parseNewsRss(XML);
check("RSS: pomija link inny niż http(s)", parsed.length === 4 && !parsed.some((n) => n.link.startsWith("javascript")));
check("RSS: tytuł bez dopisanego serwisu, encje odkodowane", parsed[0].tytul === "Stary & dobry" && parsed[0].serwis === "Serwis A");
const news = await getNews({ temat: "test" }, { fetch: fakeFetch(XML) });
check("getNews: 3 najnowsze, od najnowszej", news.ok && news.wiadomosci.length === 3 && news.wiadomosci.map((n) => n.tytul).join("|") === "Najnowszy|Środkowy|Czwarty");
check("getNews: link dokładnie z RSS", news.ok && news.wiadomosci[0].link === "https://news.google.com/b");
const down = await getNews({ temat: "test" }, { fetch: fakeFetch("x", 503) });
check("getNews: serwis nie odpowiada → komunikat", !down.ok && /Google News/.test(down.komunikat));
const notRss = await getNews({ temat: "test" }, { fetch: fakeFetch("<html></html>") });
check("getNews: odpowiedź nie-RSS → komunikat", !notRss.ok);
const empty = await getNews({ temat: "test" }, { fetch: fakeFetch(rss("")) });
check("getNews: brak wiadomości → ok, pusta lista", empty.ok && empty.wiadomosci.length === 0);

// --- sekret
check("Bearer + poprawny sekret → OK", isAuthorizedBearer("Bearer abc123", "abc123"));
check("Zły sekret / brak nagłówka / brak zmiennej → odmowa",
  !isAuthorizedBearer("Bearer zly", "abc123") && !isAuthorizedBearer(null, "abc123") && !isAuthorizedBearer("Bearer abc123", undefined) && !isAuthorizedBearer("abc123", "abc123") && !isAuthorizedBearer("Bearer ", ""));
check("Brakujące zmienne – same nazwy", missingBriefingEnv({}).join(",").includes("SUPABASE_SECRET_KEY") && missingBriefingEnv({ OPENROUTER_API_KEY: "k", OPENROUTER_MODEL: "m", SUPABASE_URL: "u", SUPABASE_SECRET_KEY: "s" }).length === 0);

// --- briefing
const weatherOk = { ok: true, miasto: "Londyn", kraj: "UK", data: "2026-12-01", temperaturaMinC: 3, temperaturaMaxC: 8, opadyMm: 1.2, opis: "deszcz", zrodlo: "Open-Meteo", pobrano: "x" };
const rate = (kod, kurs) => ({ ok: true, waluta: kod, kod, kursPLN: kurs, dataKursu: "2026-12-01", tabela: "A", zrodlo: "NBP", pobrano: "x" });
const newsOk = { ok: true, temat: "t", wiadomosci: news.wiadomosci, zrodlo: "Google News", pobrano: "x" };
const saved = [];
let summarized = "";
const baseDeps = (over = {}) => ({
  model: null,
  getWeather: async () => weatherOk,
  getCurrency: async (w) => rate(w, w === "EUR" ? 4.2345 : 3.9876),
  getNews: async () => newsOk,
  save: async (row) => { saved.push(row); return { id: 7, created_at: "2026-12-01T07:00:00Z" }; },
  summarize: async (data) => { summarized = data; return "Dziś w Londynie pada. Zobacz https://zly.example/link dalej."; },
  ...over,
});
const r1 = await createBriefing(baseDeps(), "cron");
check("Briefing OK: zapis z status ok i trigger_type cron", r1.ok && saved.length === 1 && saved[0].status === "ok" && saved[0].trigger_type === "cron");
check("Briefing: sources zapisane (pogoda, kursy, wiadomości)", saved[0].sources.pogoda.ok && saved[0].sources.kursy.length === 2 && saved[0].sources.wiadomosci.length === 3);
check("Linki dopisuje kod – dokładnie z RSS", r1.ok && r1.content.includes("https://news.google.com/b") && r1.content.includes("https://news.google.com/c"));
check("Link wpisany przez model usunięty", r1.ok && !r1.content.includes("zly.example"));
check("Model dostaje dane bez linków", summarized.includes("<dane>") && !summarized.includes("news.google.com"));
check("Tematy: oba z wyboru Malwiny, miasto Londyn", BRIEFING_TOPICS.length === 2 && BRIEFING_TOPICS[0].temat === "alarmy pożarowe i włamaniowe UK" && BRIEFING_TOPICS[1].temat === "fire and intruder alarms UK" && BRIEFING_CITY === "Londyn");
check("Powtórzony link z dwóch tematów – raz", r1.ok && (r1.content.match(/news\.google\.com\/b/g) ?? []).length === 1);

saved.length = 0;
const r2 = await createBriefing(baseDeps({ getWeather: async () => ({ ok: false, komunikat: "Źródło nie odpowiada (Open-Meteo).", pobrano: "x" }), getNews: async () => ({ ...newsOk, wiadomosci: [] }) }), "cron");
check("Brak pogody i wiadomości → briefing mówi wprost, czego brakuje", r2.ok && r2.content.includes("Czego dziś brakuje") && r2.content.includes("Open-Meteo") && r2.content.includes("brak wiadomości z ostatnich 7 dni"));
check("Braki trafiają też do danych modelu", briefingDataForModel(r2.sources).includes("braki"));

saved.length = 0;
const r3 = await createBriefing(baseDeps({ summarize: async () => { throw new Error("x"); } }), "cron");
check("Model nie odpowiada → nic nie zapisuje, błąd po polsku", !r3.ok && saved.length === 0 && r3.komunikat === BRIEFING_MESSAGES.modelFailed);
const r4 = await createBriefing(baseDeps({ summarize: async () => "   " }), "cron");
check("Puste podsumowanie → nic nie zapisuje", !r4.ok && saved.length === 0);
const r5 = await createBriefing(baseDeps({ save: async () => { throw new Error("db"); } }), "cron");
check("Zapis nieudany → czytelny błąd", !r5.ok && r5.komunikat === BRIEFING_MESSAGES.saveFailed);
check("stripLinks", stripLinks("a https://x.pl/b c") === "a c");
check("Treść: kursy z przecinkiem", buildBriefingContent("S.", r1.sources).includes("1 EUR = 4,2345 zł"));

// --- endpoint
let built = 0;
const env = { OPENROUTER_API_KEY: "k", OPENROUTER_MODEL: "m", SUPABASE_URL: "u", SUPABASE_SECRET_KEY: "s" };
const handler = (over = {}) => createCronHandler({
  getSecret: () => "sekret-testowy", getEnv: () => env, triggerType: "cron", log: () => {},
  buildDeps: () => { built++; return baseDeps(); }, ...over,
});
const req = (h) => new Request("http://localhost/api/cron/morning", { headers: h ? { Authorization: h } : {} });
let res = await handler()(req());
check("Bez nagłówka → 401, nic nie uruchamia", res.status === 401 && built === 0);
res = await handler()(req("Bearer zly"));
check("Zły sekret → 401, nic nie uruchamia", res.status === 401 && built === 0);
res = await handler({ getSecret: () => undefined })(req("Bearer undefined"));
check("Brak CRON_SECRET → 401", res.status === 401 && built === 0);
res = await handler({ getEnv: () => ({ ...env, SUPABASE_SECRET_KEY: undefined }) })(req("Bearer sekret-testowy"));
const missBody = await res.json();
check("Brak zmiennej → błąd z nazwą, bez wartości", res.status === 500 && missBody.komunikat.includes("SUPABASE_SECRET_KEY") && !missBody.komunikat.includes("sekret-testowy") && built === 0);
res = await handler()(req("Bearer sekret-testowy"));
const okBody = await res.json();
check("Poprawny sekret → 200 i treść briefingu", res.status === 200 && okBody.ok && okBody.id === 7 && okBody.content.includes("news.google.com"));
check("Odpowiedź bez pamięci podręcznej (no-store)", res.headers.get("cache-control") === "no-store");
res = await handler({ buildDeps: () => baseDeps({ summarize: async () => { throw new Error(); } }) })(req("Bearer sekret-testowy"));
check("Briefing nie powstał → 502 z komunikatem", res.status === 502 && (await res.json()).komunikat === BRIEFING_MESSAGES.modelFailed);

// --- pliki
const route = read("app/api/cron/morning/route.ts");
check("Endpoint: GET, force-dynamic, maxDuration 70", /export async function GET/.test(route) && route.includes('dynamic = "force-dynamic"') && route.includes("maxDuration = 70"));
check("Endpoint: sekret z CRON_SECRET, trigger cron", route.includes("process.env.CRON_SECRET") && route.includes('triggerType: "cron"'));
check("Bez wyszukiwania przez model w briefingu", !read("lib/amber-briefing.ts").includes("webSearch") && !route.includes("webSearch"));
check("Model briefingu: OPENROUTER_BRIEFING_MODEL albo model czatu", /OPENROUTER_BRIEFING_MODEL \|\| process\.env\.OPENROUTER_MODEL/.test(read("lib/model.ts")));
const proxy = read("lib/supabase-auth/proxy.ts");
check("Proxy nie przenosi /api/ na logowanie", proxy.includes('pathname.startsWith("/api/")'));
check(".env.example: same nazwy CRON_SECRET i WEBHOOK_SECRET", /^CRON_SECRET=$/m.test(read(".env.example")) && /^WEBHOOK_SECRET=$/m.test(read(".env.example")));
check("baza.sql: definicja briefings", read("baza.sql").includes("create table if not exists public.briefings") && read("baza.sql").includes("enable row level security"));
check("AGENTS.md: dwa wyjątki", read("AGENTS.md").includes("Tabela briefings korzysta z klucza secret") && read("AGENTS.md").includes("sprawdzają sekret zamiast zalogowanej osoby"));
check("package.json: briefing:test", JSON.parse(read("package.json")).scripts["briefing:test"] === "node scripts/briefing-test.mjs");
const script = read("scripts/briefing-test.mjs");
check("Skrypt: loadEnvFile, nie wypisuje sekretu", script.includes("process.loadEnvFile") && !/console\.log\([^)]*secret/.test(script));

console.log(`\nWynik: ${ok} OK, ${bad} błędów`);
process.exit(bad ? 1 : 0);
