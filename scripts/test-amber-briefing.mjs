// Lekcja 9: poranny briefing – RSS Google News, sekret automatu (401), linki z RSS, braki źródeł, zapis.
// Uruchamianie: node --experimental-strip-types scripts/test-amber-briefing.mjs
import { readFileSync } from "node:fs";
import { getNews, parseNewsRss, newsRssUrl } from "../lib/amber-tools-api.ts";
import {
  BRIEFING_TOPICS, BRIEFING_CITY, BRIEFING_MESSAGES, isAuthorizedBearer, missingBriefingEnv,
  createBriefing, createCronHandler, buildBriefingContent, briefingDataForModel, stripLinks,
  inventedNumbers, collectBriefingData, briefingStatus, BRIEFING_POSTCODE, triggerFromRequest,
  fmtTimeZone, dateInBriefingZone, briefingHeader, briefingSummaryLine, BRIEFING_TIMEZONE,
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
const crimeOk = { ok: true, kodPocztowy: "SW16 5DJ", typLokalizacji: "pełny kod pocztowy", obszar: "Lambeth", obszarDzialaniaAmber: "w_obszarze", promien: "ok. 1 mila (ok. 1,6 km)", miesiac: "2026-10", miesiacOpis: "październik 2026", lacznie: 250, kategorie: [{ kategoria: "przemoc i przestępstwa seksualne", liczba: 90 }, { kategoria: "włamania", liczba: 17 }], uwagi: "", zrodlo: "data.police.uk", pobrano: "x" };
const saved = [];
let summarized = "";
const baseDeps = (over = {}) => ({
  model: null,
  getWeather: async () => weatherOk,
  getCurrency: async (w) => rate(w, w === "EUR" ? 4.2345 : 3.9876),
  getNews: async () => newsOk,
  getCrime: async () => crimeOk,
  save: async (row) => { saved.push(row); return { id: 7, created_at: "2026-12-01T07:00:00Z" }; },
  now: () => new Date("2026-12-01T07:00:00Z"),
  summarize: async (data) => { summarized = data; return "Dziś w Londynie pada, od 3 do 8 stopni. Zobacz https://zly.example/link dalej."; },
  ...over,
});
const r1 = await createBriefing(baseDeps(), "cron");
check("Briefing OK: zapis z status ok i trigger_type cron", r1.ok && r1.status === "ok" && saved.length === 1 && saved[0].status === "ok" && saved[0].trigger_type === "cron");
check("Briefing: dane osobno od podsumowania", saved[0].sources.dane.pogoda.ok && saved[0].sources.dane.kursy.length === 2 && saved[0].sources.dane.wiadomosci.length === 3 && saved[0].sources.podsumowanie.autor === "model AI" && !saved[0].sources.dane.podsumowanie);
const z = saved[0].sources.zrodla;
check("Metryczki: pogoda – Open-Meteo, dzień danych, godzina pobrania", z.some((m) => m.zrodlo === "Open-Meteo" && m.ok && m.dzienDanych === "2026-12-01" && m.pobrano === "2026-12-01T07:00:00.000Z"));
check("Metryczki: kursy – NBP z datą kursu", z.filter((m) => m.zrodlo === "NBP" && m.dzienDanych === "2026-12-01").length === 2);
check("Metryczki: oba kanały Google News", z.filter((m) => m.zrodlo === "Google News" && m.ok).length === 2);
check("Treść: osobne części Podsumowanie (AI) i Dane źródłowe", r1.ok && r1.content.includes("Podsumowanie (AI):") && r1.content.includes("Dane źródłowe:") && r1.content.indexOf("Podsumowanie (AI):") < r1.content.indexOf("Dane źródłowe:"));
check("Linki dopisuje kod – dokładnie z RSS", r1.ok && r1.content.includes("https://news.google.com/b") && r1.content.includes("https://news.google.com/c"));
check("Link wpisany przez model usunięty", r1.ok && !r1.content.includes("zly.example"));
check("Model dostaje dane bez linków", summarized.includes("<dane>") && !summarized.includes("news.google.com"));
check("Tematy: oba z wyboru Malwiny, miasto Londyn", BRIEFING_TOPICS.length === 2 && BRIEFING_TOPICS[0].temat === "alarmy pożarowe i włamaniowe UK" && BRIEFING_TOPICS[1].temat === "fire and intruder alarms UK" && BRIEFING_CITY === "Londyn");
check("Powtórzony link z dwóch tematów – raz", r1.ok && (r1.content.match(/news\.google\.com\/b/g) ?? []).length === 1);

saved.length = 0;
const r2 = await createBriefing(baseDeps({ summarize: async () => "Dziś brak pogody i wiadomości.", getWeather: async () => ({ ok: false, komunikat: "Źródło nie odpowiada (Open-Meteo).", pobrano: "x" }), getNews: async () => ({ ...newsOk, wiadomosci: [] }) }), "cron");
check("Brak pogody i wiadomości → status częściowy, mówi wprost, czego brakuje", r2.ok && r2.status === "częściowy" && saved[0].status === "częściowy" && r2.content.includes("Czego dziś brakuje") && r2.content.includes("Open-Meteo") && r2.content.includes("brak wiadomości z ostatnich 7 dni"));

// Dla szybkich: włamania w okolicy SW16 5DJ
saved.length = 0;
const rCr = await createBriefing(baseDeps({ summarize: async (d) => { summarized = d; return "W październiku 2026 w okolicy było 17 włamań."; } }), "cron");
check("Dla szybkich: kod pocztowy SW16 5DJ", BRIEFING_POSTCODE === "SW16 5DJ");
check("Włamania: liczba włamań i wszystkich zgłoszeń w treści", rCr.ok && rCr.content.includes("Włamania w okolicy SW16 5DJ (Lambeth)") && rCr.content.includes("październik 2026: 17 włamań, wszystkich zgłoszeń 250"));
check("Włamania: metryczka data.police.uk z miesiącem danych", saved[0].sources.zrodla.some((m) => m.zrodlo === "data.police.uk" && m.ok && m.dzienDanych === "2026-10" && /opóźnieniem/.test(m.uwaga)));
check("Włamania: w danych zapisanych osobno i w danych dla modelu", saved[0].sources.dane.wlamania.wlamania === 17 && summarized.includes('"wlamania": 17'));
check("Włamania: liczby od modelu zgodne z danymi → status ok", rCr.ok && rCr.status === "ok");
saved.length = 0;
const rCrDown = await createBriefing(baseDeps({ summarize: async () => "Brak danych o włamaniach.", getCrime: async () => ({ ok: false, komunikat: "Źródło nie odpowiada (data.police.uk).", pobrano: "x" }) }), "cron");
check("Włamania: źródło nie odpowiada → częściowy, mówi czego brakuje", rCrDown.ok && rCrDown.status === "częściowy" && rCrDown.content.includes("Włamania w okolicy SW16 5DJ: Źródło nie odpowiada (data.police.uk)."));
check("Włamania: 0 włamań, gdy brak tej kategorii", (await collectBriefingData(baseDeps({ getCrime: async () => ({ ...crimeOk, kategorie: [] }) }))).wlamania.wlamania === 0);

// Standard: kurs z poprzedniego dnia roboczego
saved.length = 0;
const rOld = await createBriefing(baseDeps({ summarize: async () => "Kurs EUR to 4,2345 zł.", getCurrency: async (w) => ({ ...rate(w, w === "EUR" ? 4.2345 : 3.9876), dataKursu: "2026-11-27" }), now: () => new Date("2026-11-30T07:00:00Z") }), "cron");
check("Kurs z poprzedniego dnia roboczego → data i uwaga", rOld.ok && rOld.content.includes("kurs z 27.11.2026 (ostatni dzień roboczy z kursem NBP)") && saved[0].sources.zrodla.some((m) => m.zrodlo === "NBP" && /27\.11\.2026/.test(m.uwaga ?? "")));
check("Uwaga o dacie kursu trafia do danych modelu", briefingDataForModel(rOld.sources).includes("ostatni dzień roboczy"));

// Standard: żadne źródło nie odpowiada → wiersz „błąd”, bez modelu
saved.length = 0;
let modelCalls = 0;
const down2 = { ok: false, komunikat: "Serwis nie odpowiada.", pobrano: "x" };
const rErr = await createBriefing(baseDeps({ summarize: async () => { modelCalls++; return "x"; }, getWeather: async () => down2, getCurrency: async () => down2, getNews: async () => down2, getCrime: async () => down2 }), "cron");
check("Żadne źródło → status błąd, przyczyna zapisana, model NIE wywołany", !rErr.ok && rErr.status === "błąd" && saved.length === 1 && saved[0].status === "błąd" && saved[0].content.includes("Przyczyna") && saved[0].sources.podsumowanie === null && modelCalls === 0);
check("Status: tylko wiadomości odpowiedziały → częściowy, nie błąd", briefingStatus(await collectBriefingData(baseDeps({ getWeather: async () => down2, getCurrency: async () => down2 }))) === "częściowy");

// Standard: model wymyśla liczbę → podsumowanie odrzucone, status częściowy
saved.length = 0;
const rInv = await createBriefing(baseDeps({ summarize: async () => "Jutro będzie 25 stopni, a kurs EUR wzrośnie do 4,9." }), "cron");
check("Liczba spoza danych → podsumowanie odrzucone, status częściowy", rInv.ok && rInv.status === "częściowy" && saved[0].sources.podsumowanie === null && rInv.content.includes("Podsumowanie AI odrzucone") && rInv.content.includes("25"));
check("inventedNumbers: liczby z danych są OK", inventedNumbers("Od 10,6 do 13,8 stopni, EUR 4,4522, 1 grudnia, 3 wiadomości.", '{"minC":10.6,"maxC":13.8,"kursPLN":4.4522,"dzien":"2026-12-01"}').length === 0);
check("inventedNumbers: wymyślona liczba wykryta", inventedNumbers("Kurs 4,50 zł.", '{"kursPLN":4.4522}').join() === "4,50");
{ const d = briefingDataForModel(r1.sources); check("Dane dla modelu: wiadomości przed włamaniami, pogoda i kursy na końcu", d.indexOf('"wiadomosci"') < d.indexOf('"wlamania"') && d.indexOf('"wlamania"') < d.indexOf('"pogoda"') && d.indexOf('"pogoda"') < d.indexOf('"kursy"')); }
check("Instrukcja: najpierw najważniejsza wiadomość, pogoda i kursy na końcu", /Zacznij od NAJWAŻNIEJSZEJ wiadomości/.test((await import("../lib/amber-briefing.ts")).BRIEFING_INSTRUCTIONS) && /Pogodę i kursy walut podaj NA KOŃCU/.test((await import("../lib/amber-briefing.ts")).BRIEFING_INSTRUCTIONS));
check("Instrukcja: liczby dokładnie, nic nie dopowiadaj", /DOKŁADNIE tak, jak są w danych/.test((await import("../lib/amber-briefing.ts")).BRIEFING_INSTRUCTIONS));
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
check("Poprawny sekret → 200, status i treść briefingu", res.status === 200 && okBody.ok && okBody.id === 7 && okBody.status === "ok" && okBody.content.includes("news.google.com"));
check("Odpowiedź bez pamięci podręcznej (no-store)", res.headers.get("cache-control") === "no-store");
res = await handler({ buildDeps: () => baseDeps({ summarize: async () => { throw new Error(); } }) })(req("Bearer sekret-testowy"));
check("Briefing nie powstał → 502 z komunikatem", res.status === 502 && (await res.json()).komunikat === BRIEFING_MESSAGES.modelFailed);

// Warsztat 2: wyzwalacz w endpoincie z nagłówka Vercel Cron
saved.length = 0;
const hNoType = createCronHandler({ getSecret: () => "sekret-testowy", getEnv: () => env, log: () => {}, buildDeps: () => baseDeps() });
res = await hNoType(new Request("http://localhost/api/cron/morning", { headers: { Authorization: "Bearer sekret-testowy", "x-vercel-cron-schedule": "0 5 * * *" } }));
const cronBody = await res.json();
check("Endpoint: z nagłówkiem x-vercel-cron-schedule zapisuje „cron”", res.status === 200 && saved[0]?.trigger_type === "cron" && cronBody.trigger_type === "cron");
saved.length = 0;
res = await hNoType(req("Bearer sekret-testowy"));
check("Endpoint: bez nagłówka cron zapisuje „ręcznie”", res.status === 200 && saved[0]?.trigger_type === "ręcznie");
saved.length = 0;
res = await hNoType(new Request("http://localhost/api/cron/morning", { headers: { "x-vercel-cron-schedule": "0 5 * * *" } }));
check("Endpoint: sam nagłówek cron bez sekretu → 401", res.status === 401 && saved.length === 0);

// Standard W2: czas Londynu z dopiskiem strefy, jeden cron dziennie, krótkie podsumowanie
check("Strefa w jednym miejscu: Europe/London", BRIEFING_TIMEZONE === "Europe/London");
check("Czas zimą: GMT", fmtTimeZone("2026-12-02T05:12:00Z") === "05:12 (czas Londyn, GMT)");
check("Czas latem: o godzinę później + inna strefa", /^06:12 \(czas Londyn, (BST|GMT\+1)\)$/.test(fmtTimeZone("2026-07-02T05:12:00Z")));
check("Data w strefie Londynu (przełom dnia latem)", dateInBriefingZone("2026-07-01T23:30:00Z") === "2026-07-02" && dateInBriefingZone("2026-12-01T23:30:00Z") === "2026-12-01");
check("Nagłówek treści z datą i strefą", briefingHeader("2026-12-02T05:12:00Z") === "Briefing z 02.12.2026, 05:12 (czas Londyn, GMT)");
check("Treść briefingu zaczyna się od nagłówka z czasem", r1.ok && r1.content.startsWith("Briefing z 01.12.2026, 07:00 (czas Londyn, GMT)"));
check("Podsumowanie linii", briefingSummaryLine("cron", "ok", "2026-12-02T05:12:00Z") === "cron · ok · 05:12 (czas Londyn, GMT)");

const cronReq = () => new Request("http://localhost/api/cron/morning", { headers: { Authorization: "Bearer sekret-testowy", "x-vercel-cron-schedule": "0 5 * * *" } });
let builtCount = 0;
const hDedup = (latest, over = {}) => createCronHandler({
  getSecret: () => "sekret-testowy", getEnv: () => env, log: () => {}, now: () => new Date("2026-12-02T05:40:00Z"),
  findLatestCron: async () => latest,
  buildDeps: () => { builtCount++; return baseDeps({ now: () => new Date("2026-12-02T05:40:00Z") }); }, ...over,
});
saved.length = 0; builtCount = 0;
res = await hDedup({ id: 9, created_at: "2026-12-02T05:10:00+00:00", status: "ok" })(cronReq());
let dd = await res.json();
check("Drugi cron tego samego dnia → „już jest”, bez danych i modelu, bez zapisu", res.status === 200 && dd.ok && dd.juzJest && dd.id === 9 && saved.length === 0 && builtCount === 0 && dd.komunikat.includes("już jest"));
check("„Już jest” – podsumowanie z godziną", dd.podsumowanie === "cron · już jest (id 9, ok) · 05:10 (czas Londyn, GMT)");
saved.length = 0; builtCount = 0;
res = await hDedup({ id: 8, created_at: "2026-12-01T05:10:00+00:00", status: "ok" })(cronReq());
dd = await res.json();
check("Cron z wczoraj → dziś tworzy nowy", res.status === 200 && !dd.juzJest && saved.length === 1 && saved[0].trigger_type === "cron");
check("Odpowiedź: podsumowanie wyzwalacz · status · godzina", dd.podsumowanie === "cron · ok · 07:00 (czas Londyn, GMT)" || /^cron · ok · \d\d:\d\d \(czas Londyn, GMT\)$/.test(dd.podsumowanie));
saved.length = 0; builtCount = 0;
res = await hDedup({ id: 9, created_at: "2026-12-02T05:10:00+00:00", status: "ok" })(req("Bearer sekret-testowy"));
dd = await res.json();
check("Ręczne wywołanie zawsze tworzy nowy (mimo dzisiejszego crona)", res.status === 200 && !dd.juzJest && saved.length === 1 && saved[0].trigger_type === "ręcznie" && dd.podsumowanie.startsWith("ręcznie · ok · "));
saved.length = 0;
res = await hDedup(null)(cronReq());
check("Brak wcześniejszego crona → tworzy", res.status === 200 && saved.length === 1);
saved.length = 0;
res = await hDedup(null, { findLatestCron: async () => { throw new Error("db"); } })(cronReq());
check("Nie da się sprawdzić → tworzy (lepiej drugi niż żaden)", res.status === 200 && saved.length === 1);
saved.length = 0;
let checked = 0;
res = await hDedup(null, { findLatestCron: async () => { checked++; return null; } })(new Request("http://localhost/api/cron/morning", { headers: { "x-vercel-cron-schedule": "0 5 * * *" } }));
check("Bez sekretu → 401, nawet nie sprawdza bazy", res.status === 401 && checked === 0 && saved.length === 0);
const routeTxt = read("app/api/cron/morning/route.ts");
check("Endpoint: findLatestCron z bazy", routeTxt.includes("findLatestCron: () => findLatestCronBriefing()"));
check("Supabase: tylko tabela briefings, trigger cron", /from\("briefings"\)[\s\S]*eq\("trigger_type", "cron"\)/.test(read("lib/supabase.ts")));

// --- pliki
const route = read("app/api/cron/morning/route.ts");
check("Endpoint: GET, force-dynamic, maxDuration 70", /export async function GET/.test(route) && route.includes('dynamic = "force-dynamic"') && route.includes("maxDuration = 70"));
check("Endpoint: sekret z CRON_SECRET, wyzwalacz z nagłówka", route.includes("process.env.CRON_SECRET") && !route.includes("triggerType:"));
check("Wyzwalacz: x-vercel-cron-schedule → cron, brak → ręcznie",
  triggerFromRequest(new Request("http://x", { headers: { "x-vercel-cron-schedule": "0 5 * * *" } })) === "cron" && triggerFromRequest(new Request("http://x")) === "ręcznie");
const vj = JSON.parse(read("vercel.json"));
check("vercel.json: jeden cron /api/cron/morning, codziennie 5:00 UTC (0 5 * * *) – zadanie domowe 9", Array.isArray(vj.crons) && vj.crons.length === 1 && vj.crons[0].path === "/api/cron/morning" && vj.crons[0].schedule === "0 5 * * *");
const [cMin, cHour, cDom, cMon, cDow] = vj.crons[0].schedule.split(" ");
check("Harmonogram: najwyżej raz dziennie (jedna minuta i jedna godzina), dzień tygodnia cyfrą 0–6", /^\d+$/.test(cMin) && /^\d+$/.test(cHour) && /^[0-6](-[0-6])?(,[0-6])*$|^\*$/.test(cDow) && cDom === "*" && cMon === "*");
check("package.json: briefing:prod", JSON.parse(read("package.json")).scripts["briefing:prod"] === "node scripts/briefing-test.mjs --prod");
check("Endpoint: włamania z narzędzia lekcji 4 (getCrimeStats + checkArea)", route.includes("getCrimeStats({ kodPocztowy }, {}, { areaCheck: checkArea })"));
check("Bez wyszukiwania przez model w briefingu", !read("lib/amber-briefing.ts").includes("webSearch") && !route.includes("webSearch"));
check("Model briefingu: OPENROUTER_BRIEFING_MODEL albo model czatu", /OPENROUTER_BRIEFING_MODEL \|\| process\.env\.OPENROUTER_MODEL/.test(read("lib/model.ts")));
const proxy = read("lib/supabase-auth/proxy.ts");
check("Proxy nie przenosi /api/ na logowanie", proxy.includes('pathname.startsWith("/api/")'));
check(".env.example: same nazwy CRON_SECRET i WEBHOOK_SECRET", /^CRON_SECRET=$/m.test(read(".env.example")) && /^WEBHOOK_SECRET=$/m.test(read(".env.example")));
check("baza.sql: definicja briefings", read("baza.sql").includes("create table if not exists public.briefings") && read("baza.sql").includes("enable row level security"));
check("AGENTS.md: dwa wyjątki", read("AGENTS.md").includes("Tabela briefings korzysta z klucza secret") && read("AGENTS.md").includes("sprawdzają sekret zamiast zalogowanej osoby"));
check("package.json: briefing:test", JSON.parse(read("package.json")).scripts["briefing:test"] === "node scripts/briefing-test.mjs");
const script = read("scripts/briefing-test.mjs");
check("Skrypt pokazuje status briefingu", script.includes("status: ${body.status}"));
check("Skrypt: loadEnvFile, nie wypisuje sekretu", script.includes("process.loadEnvFile") && !/console\.log\([^)]*secret/.test(script));

console.log(`\nWynik: ${ok} OK, ${bad} błędów`);
process.exit(bad ? 1 : 0);
