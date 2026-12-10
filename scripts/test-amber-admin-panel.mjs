// Lekcja 11, Warsztat 2: panel administratora – cztery metryki, wykresy, użytkownicy, blokada konta, dostęp.
// Uruchamianie: node --experimental-strip-types scripts/test-amber-admin-panel.mjs
import { readFileSync } from "node:fs";
import {
  BLOCKED_ATTEMPT_KINDS, blockDecision, buildMetrics, buildUserRows, dayKey, formatCost, isBanned, isUuid, lastDays,
} from "../lib/amber-admin-panel.ts";
import { MODEL_PRICES, estimateCost, priceFor } from "../lib/amber-model-prices.ts";
import { checkRateLimit, RATE_LIMIT_MESSAGES } from "../lib/amber-rate-limit.ts";
import { AUTH_MESSAGES, authErrorMessage } from "../lib/amber-auth-messages.ts";

let ok = 0, bad = 0;
const check = (name, cond, extra = "") => { if (cond) { ok++; console.log(`✅ ${name}`); } else { bad++; console.log(`❌ NIE: ${name} ${extra}`); } };
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const NOW = new Date("2026-12-10T17:00:00Z"); // 18:00 w Warszawie

console.log("\n=== 1. Dni i ceny ===");
check("Dzień w czasie polskim: 23:30 UTC 9.12 → 10.12", dayKey("2026-12-09T23:30:00Z") === "2026-12-10");
const days = lastDays(NOW);
check("7 dni, od 4.12 do dziś (10.12), bez dziur", days.length === 7 && days[0] === "2026-12-04" && days[6] === "2026-12-10", days.join());
check("Zmiana czasu (marzec): nadal 7 różnych dni", new Set(lastDays(new Date("2027-03-30T10:00:00Z"))).size === 7);
check("Ceny w jednym pliku: model czatu, briefingu i embeddingów", ["google/gemini-3.8-flash", "google/gemini-3.5-flash-lite", "openai/text-embedding-3-small"].every((m) => MODEL_PRICES[m]));
check("Szacunek: 1 mln wejściowych + 1 mln wyjściowych (Gemini 3.8 Flash) = $4.50", Math.abs(estimateCost("google/gemini-3.8-flash", 1_000_000, 1_000_000) - 4.5) < 1e-9);
check("Model z dopiskiem wersji rozpoznany; nieznany (obrazy) → null", priceFor("google/gemini-3.8-flash-001") !== null && estimateCost("google/gemini-3.1-flash-image-preview", 10, 10) === null && estimateCost(null, 5, 5) === null);

console.log("\n=== 2. Cztery metryki ===");
const usage = [
  { created_at: "2026-12-10T10:00:00Z", user_id: "u1", model: "google/gemini-3.8-flash", input_tokens: 1000, output_tokens: 200 },
  { created_at: "2026-12-10T11:00:00Z", user_id: "u2", model: "google/gemini-3.8-flash", input_tokens: 500, output_tokens: 100 },
  { created_at: "2026-12-08T11:00:00Z", user_id: "u1", model: "google/gemini-3.1-flash-image-preview", input_tokens: 10, output_tokens: 1290 },
  { created_at: "2026-12-07T09:00:00Z", user_id: "u3", model: null, input_tokens: 0, output_tokens: 0 },
  { created_at: "2026-11-20T09:00:00Z", user_id: "u9", model: "google/gemini-3.8-flash", input_tokens: 9999, output_tokens: 9999 },
];
const conversations = [
  { created_at: "2026-12-10T09:00:00Z", user_id: "u1" },
  { created_at: "2026-12-05T09:00:00Z", user_id: "u2" },
  { created_at: "2026-11-01T09:00:00Z", user_id: "u2" },
];
const m = buildMetrics({ usage, conversations, totalAccounts: 4 }, NOW, estimateCost);
check("Użytkownicy: 3 aktywne konta w 7 dniach (stare wiersze pominięte)", m.activeUsers === 3, String(m.activeUsers));
check("Rozmowy: 2 z 7 dni", m.conversations === 2, String(m.conversations));
check("Tokeny: wejściowe + wyjściowe z 7 dni", m.tokens === 1000 + 200 + 500 + 100 + 10 + 1290 && m.inputTokens === 1510 && m.outputTokens === 1590, String(m.tokens));
const expected = estimateCost("google/gemini-3.8-flash", 1500, 300);
check("Koszt: szacunek tylko ze znanych cen; obraz liczony jako „bez ceny”", Math.abs(m.cost - expected) < 1e-12 && m.unknownCostCalls === 1, `${m.cost} ${m.unknownCostCalls}`);
check("Wykres: 7 punktów, dzień bez danych = 0 (nie pominięty)", m.series.length === 7 && m.series.find((p) => p.day === "2026-12-06").tokens === 0 && m.series.find((p) => p.day === "2026-12-06").cost === 0);
check("Wykres: dziś 2 użytkowników, 1 rozmowa", m.series[6].users === 2 && m.series[6].conversations === 1);
const onlyImages = buildMetrics({ usage: [usage[2]], conversations: [], totalAccounts: 1 }, NOW, estimateCost);
check("Same wywołania bez ceny → koszt „brak danych”, nie zero", onlyImages.cost === null && formatCost(onlyImages.cost) === "brak danych");
check("Brak wywołań → koszt 0", buildMetrics({ usage: [], conversations: [], totalAccounts: 0 }, NOW, estimateCost).cost === 0);

console.log("\n=== 2b. Standard: 7 / 30 dni i podział tokenów ===");
{
  const m30 = buildMetrics({ usage, conversations, totalAccounts: 4 }, NOW, estimateCost, 30);
  check("30 dni: 30 punktów na wykresie, od 11.11 do dziś", m30.series.length === 30 && m30.days[0] === "2026-11-11" && m30.days[29] === "2026-12-10", m30.days[0]);
  check("30 dni ≥ 7 dni dla każdej liczby (nigdy nie maleje)", m30.activeUsers >= m.activeUsers && m30.conversations >= m.conversations && m30.tokens >= m.tokens && m30.cost >= m.cost && m30.calls >= m.calls);
  check("30 dni obejmuje wiersz z 20.11 (u9), a 1.11 już nie", m30.activeUsers === 4 && m30.conversations === 2, `${m30.activeUsers} ${m30.conversations}`);
  check("Podział tokenów: wejściowe + wyjściowe = razem (też dzień po dniu)", m30.inputTokens + m30.outputTokens === m30.tokens && m30.series.every((p) => p.inputTokens + p.outputTokens === p.tokens));
  const page = read("app/admin/dashboard/page.tsx");
  check("Strona: przełącznik 7 / 30 dni, dowolna inna wartość → 7, ten sam okres dla kafelków i wykresów",
    page.includes("const PERIODS = [7, 30] as const;") && page.includes("loadAdminDashboard(new Date(), days)") && page.includes("?? PANEL_DAYS") && page.includes("<Charts series={metrics.series} />"));
  check("Kafelek tokenów: wejściowe i wyjściowe; wykres: dwa kolory w jednym słupku", page.includes("wejściowe: {formatNumber(metrics.inputTokens)}") && /stackId="t"[\s\S]*stackId="t"/.test(read("app/admin/dashboard/charts.tsx")));
  check("Koszt: przy kafelku liczba wywołań bez ceny", page.includes("Koszt nieznany dla {formatNumber(metrics.unknownCostCalls)} z {formatNumber(metrics.calls)} wywołań"));
  const script = read("scripts/check-admin-access.mjs");
  check("Skrypt dostępu: /admin/dashboard (7 i 30 dni) i /admin/users – bez logowania i zwykłe konto", ["/admin/dashboard", "/admin/dashboard?okres=30", "/admin/users"].every((p) => script.includes(`"${p}"`)));
}

console.log("\n=== 2c. Dla szybkich: koszt jednej rozmowy i najczęstsze funkcje ===");
{
  const rows2 = [
    { created_at: "2026-12-10T10:00:00Z", user_id: "u1", model: "google/gemini-3.8-flash", input_tokens: 1000, output_tokens: 0, endpoint: "czat" },
    { created_at: "2026-12-10T10:05:00Z", user_id: "u1", model: "google/gemini-3.8-flash", input_tokens: 1000, output_tokens: 0, endpoint: "czat" },
    { created_at: "2026-12-09T10:00:00Z", user_id: "u2", model: "google/gemini-3.8-flash", input_tokens: 1000, output_tokens: 0, endpoint: "misje" },
  ];
  const mm = buildMetrics({ usage: rows2, conversations: conversations.slice(0, 2), totalAccounts: 2 }, NOW, estimateCost);
  check("Koszt jednej rozmowy = koszt ÷ rozmowy", Math.abs(mm.costPerConversation - mm.cost / 2) < 1e-12, String(mm.costPerConversation));
  check("Bez rozmów → „brak danych” (null), nie zero", buildMetrics({ usage: rows2, conversations: [], totalAccounts: 2 }, NOW, estimateCost).costPerConversation === null);
  check("Najczęstsze funkcje: od największej liczby, nazwy po polsku", mm.endpoints.length === 2 && mm.endpoints[0].endpoint === "czat" && mm.endpoints[0].count === 2 && mm.endpoints[0].label === "Czat" && mm.endpoints[1].label === "Misje");
  check("Cztery główne metryki bez zmian (te same pola)", ["activeUsers", "conversations", "tokens", "cost"].every((k) => k in mm));
  check("Panel czyta kolumnę endpoint z api_usage", /select\("created_at, user_id, model, input_tokens, output_tokens, endpoint"\)/.test(read("lib/supabase.ts")));
}

console.log("\n=== 3. Użytkownicy i blokada ===");
const users = [
  { id: "u1", email: "admin@x.pl", created_at: "2026-11-01T10:00:00Z", last_sign_in_at: "2026-12-10T08:00:00Z", banned_until: null },
  { id: "u2", email: "b@x.pl", created_at: "2026-11-02T10:00:00Z", last_sign_in_at: null, banned_until: "2126-01-01T00:00:00Z" },
  { id: "u3", email: "c@x.pl", created_at: "2026-11-03T10:00:00Z", last_sign_in_at: null, banned_until: "2026-12-01T00:00:00Z" },
];
const events = [
  { created_at: "2026-12-09T10:00:00Z", user_id: "u2", kind: "odrzucone wejście" },
  { created_at: "2026-12-09T11:00:00Z", user_id: "u2", kind: "limit godzinowy" },
  { created_at: "2026-12-09T12:00:00Z", user_id: "u1", kind: "blokada konta" },
];
const rows = buildUserRows({ users, conversations, usage, events }, NOW, (e) => e === "admin@x.pl");
const r1 = rows.find((r) => r.id === "u1"), r2 = rows.find((r) => r.id === "u2"), r3 = rows.find((r) => r.id === "u3");
check("Tabela: rozmowy (wszystkie), tokeny 7 dni i dziś", r1.conversations === 1 && r2.conversations === 2 && r1.tokens7d === 2500 && r1.tokensToday === 1200 && r2.tokensToday === 600, JSON.stringify(r1));
check("Zablokowane próby: tylko próby tej osoby (blokada nadana przez administratora się nie liczy)", r2.blockedAttempts === 2 && r1.blockedAttempts === 0 && !BLOCKED_ATTEMPT_KINDS.includes("blokada konta"));
check("Stan: ban w przyszłości = zablokowane, wygasły ban = aktywne", r2.blocked && !r3.blocked && !r1.blocked);
check("Administrator oznaczony jako chroniony", r1.protected && !r2.protected);
check("Domyślne sortowanie: od największego zużycia", rows[0].id === "u1");
check("isBanned: brak / przeszłość / przyszłość", !isBanned(null, NOW) && !isBanned("2020-01-01T00:00:00Z", NOW) && isBanned("2030-01-01T00:00:00Z", NOW));
const admin = { id: "u1", email: "admin@x.pl" };
const isAdm = (e) => e === "admin@x.pl" || e === "drugi-admin@x.pl";
check("Nie można zablokować siebie", !blockDecision(admin, { id: "u1", email: "admin@x.pl" }, isAdm).ok);
check("Nie można zablokować innego adresu z ADMIN_EMAILS", !blockDecision(admin, { id: "u7", email: "drugi-admin@x.pl" }, isAdm).ok);
check("Nieistniejące konto → odmowa; zwykłe konto → można", !blockDecision(admin, null, isAdm).ok && blockDecision(admin, { id: "u2", email: "b@x.pl" }, isAdm).ok);
check("Identyfikator z przeglądarki: tylko UUID", isUuid("0b6f6c1e-2c33-4b8a-9d55-1f2a3b4c5d6e") && !isUuid("u1") && !isUuid("1 or 1=1") && !isUuid(42) && !isUuid(null));

console.log("\n=== 4. Blokada działa od razu (miejsce liczenia limitów) ===");
{
  let inserts = 0;
  const db = { countSince: async () => ({ count: 0, oldest: null }), insert: async () => { inserts++; return 1; } };
  const blocked = await checkRateLimit({ id: "u2", email: "b@x.pl" }, "chat", { db, limit: 50, isBlocked: async () => true });
  check("Zablokowane konto → 403 z komunikatem, bez wpisu w liczniku", !blocked.ok && blocked.status === 403 && blocked.message === RATE_LIMIT_MESSAGES.blocked && blocked.kind === "konto zablokowane" && inserts === 0);
  const fine = await checkRateLimit({ id: "u1", email: "a@x.pl" }, "chat", { db, limit: 50, isBlocked: async () => false });
  check("Aktywne konto → przechodzi", fine.ok && inserts === 1);
  const broken = await checkRateLimit({ id: "u1", email: "a@x.pl" }, "chat", { db, limit: 50, isBlocked: async () => { throw new Error("x"); } });
  check("Błąd sprawdzenia blokady → odmowa (nie przepuszczamy)", !broken.ok && broken.status === 503);
}

check("Logowanie zablokowanego konta: jasny komunikat (kod user_banned), ten sam tekst w czacie", authErrorMessage({ code: "user_banned" }, "login") === AUTH_MESSAGES.banned && AUTH_MESSAGES.banned === RATE_LIMIT_MESSAGES.blocked && AUTH_MESSAGES.banned.includes("Amber Security Systems Ltd"));

console.log("\n=== 5. Dostęp i kod (źródła) ===");
const access = read("app/admin/admin-access.ts");
const iUser = access.indexOf("await getCurrentUser()"), iRedirect = access.indexOf("redirect(loginUrl(path))"), iAdmin = access.indexOf("isAdminEmail(user.email)");
check("Strony panelu: najpierw zalogowana osoba, potem ADMIN_EMAILS (+ ślad „brak dostępu”)", iUser > -1 && iUser < iRedirect && iRedirect < iAdmin && access.includes('"brak dostępu"'));
for (const page of ["app/admin/dashboard/page.tsx", "app/admin/users/page.tsx"]) {
  const src = read(page);
  check(`${page}: sprawdzenie dostępu PRZED odczytem danych, „Brak dostępu” dla spoza listy, dynamiczna`,
    src.indexOf("adminForPage(") > -1 && src.indexOf("adminForPage(") < src.search(/await loadAdmin(Dashboard|Users)\(/) && src.includes("Brak dostępu") && src.includes('export const dynamic = "force-dynamic"'));
}
const action = read("app/admin/users/actions.ts");
check("Akcja blokady: „use server”, zalogowana osoba i ADMIN_EMAILS przy KAŻDYM wywołaniu, przed setUserBlocked",
  action.startsWith('"use server"') && action.indexOf("getCurrentUser()") < action.indexOf("isAdminEmail(user.email)") && action.indexOf("isAdminEmail(user.email)") < action.indexOf("setUserBlocked("));
const supa = read("lib/supabase.ts");
check("Blokada: wbudowana w Supabase Auth (ban_duration), UUID sprawdzany, blockDecision, zapis w security_events",
  supa.includes("auth.admin.updateUserById(targetId, { ban_duration:") && supa.indexOf("isUuid(targetId)") < supa.indexOf("auth.admin.getUserById(targetId)") && supa.includes("blockDecision(") && /logSecurityEvent\(admin, block \? "blokada konta" : "odblokowanie konta"/.test(supa));
check("Z conversations tylko user_id i created_at (bez tytułów i treści)", !/from\("conversations"\)\.select\("[^"]*(title|content)/.test(supa) && !/from\("messages"\)[^;]*loadAdmin/.test(supa));
check("Rate limit: isBlocked przekazany do checkRateLimit", /isBlocked: client \? \(userId\) => isUserBlocked\(client, userId\)/.test(supa));
check("Wykresy: Recharts w komponencie klienckim, bez Supabase w przeglądarce", read("app/admin/dashboard/charts.tsx").startsWith('"use client"') && read("app/admin/dashboard/charts.tsx").includes('from "recharts"') &&
  !/supabase|SECRET/i.test(read("app/admin/dashboard/charts.tsx") + read("app/admin/users/users-table.tsx")));
check("Pod każdym kafelkiem: źródło (tabela) i okres; koszt podpisany „Szacunek”", (read("app/admin/dashboard/page.tsx").match(/className="admin-source"/g) ?? []).length === 6 && read("app/admin/dashboard/page.tsx").includes("<strong>Szacunek</strong>"));
check("Brak usuwania kont i podglądu rozmów w panelu", !/deleteUser|from\("messages"\)/.test(supa.slice(supa.indexOf("panel administratora"), supa.indexOf("Lekcja 7: magazyny"))) && !read("app/admin/users/users-table.tsx").includes("/history"));
check("Wspólne menu na trzech stronach panelu", ["app/admin/dashboard/page.tsx", "app/admin/users/page.tsx", "app/admin/security/page.tsx"].every((p) => read(p).includes("<AdminNav")));
check("Istniejąca strona /dashboard (zwykły użytkownik) bez zmian w dostępie", read("app/dashboard/page.tsx").includes("if (!user) redirect(loginUrl(") && !read("app/dashboard/page.tsx").includes("isAdminEmail"));
check("AGENTS.md: świadomy wyjątek 4 (panel administratora)", read("AGENTS.md").includes("Świadome wyjątki (lekcja 11)"));

console.log(`\nWynik: ${ok} zaliczonych, ${bad} niezaliczonych.`);
if (bad) process.exitCode = 1;
