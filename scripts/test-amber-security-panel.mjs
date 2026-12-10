// Lekcja 10, Warsztat 3 (krok C): panel /admin/security – alerty, top użytkowników, logi; dostęp tylko dla administratora.
// Uruchamianie: node --experimental-strip-types scripts/test-amber-security-panel.mjs
import { readFileSync } from "node:fs";
import { SECURITY_LOG_LIMIT, buildAlerts, buildTopUsers, formatWarsaw } from "../lib/amber-security-dashboard.ts";

let ok = 0, bad = 0;
const check = (name, cond, extra = "") => { if (cond) { ok++; console.log(`✅ ${name}`); } else { bad++; console.log(`❌ NIE: ${name} ${extra}`); } };
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

console.log("\n=== 1. Dane panelu ===");
check("Czas polski: 3.12.2026 19:05 UTC → 20:05 w Warszawie", formatWarsaw("2026-12-03T19:05:09Z") === "03.12.2026, 20:05:09", formatWarsaw("2026-12-03T19:05:09Z"));
{
  const alerts = buildAlerts([
    { id: 1, created_at: "2026-12-03T18:00:00Z", user_email: "a@x", kind: "limit godzinowy", reason: "czat" },
    { id: 2, created_at: "2026-12-03T19:00:00Z", user_email: "a@x", kind: "limit dzienny", reason: "czat" },
    { id: 3, created_at: "2026-12-03T18:30:00Z", user_email: "b@x", kind: "limit dzienny", reason: "misje" },
    { id: 4, created_at: "2026-12-03T19:10:00Z", user_email: "c@x", kind: "odrzucone wejście", reason: "czat" },
  ]);
  check("Alerty: tylko limity, jedno konto = jeden wiersz, najnowsze pierwsze", alerts.length === 2 && alerts[0].email === "a@x" && alerts[0].kinds.join() === "limit godzinowy,limit dzienny" && alerts[0].count === 2 && alerts[1].email === "b@x");
}
{
  const top = buildTopUsers([
    { user_email: "a@x", input_tokens: 14710, output_tokens: 2110 },
    { user_email: "b@x", input_tokens: 500, output_tokens: 20 },
    { user_email: "a@x", input_tokens: 0, output_tokens: 0 },
    { user_email: "b@x", input_tokens: 300, output_tokens: 10 },
  ]);
  check("Top: suma tokenów (wejście + wyjście) i liczba wywołań, malejąco", top[0].email === "a@x" && top[0].tokens === 16820 && top[0].calls === 2 && top[1].tokens === 830);
}

console.log("\n=== 2. Strona i dostęp ===");
{
  const page = read("app/admin/security/page.tsx");
  const iUser = page.indexOf("await getCurrentUser()"), iAdmin = page.indexOf("isAdminEmail(user.email)"), iLoad = page.indexOf("await loadSecurityDashboard()");
  check("Kolejność: logowanie → ADMIN_EMAILS → dopiero odczyt danych", iUser > 0 && iUser < iAdmin && iAdmin < iLoad);
  check("Bez logowania → /login; nie-admin → „Brak dostępu” + zdarzenie", /redirect\(loginUrl\("\/admin\/security"\)\)/.test(page) && /Brak dostępu/.test(page) && /logSecurityEvent\(user, "brak dostępu"/.test(page));
  check("Trzy części: alerty, top użytkowników, logi (50)", /Alerty/.test(page) && /Top użytkowników/.test(page) && /Logi/.test(page) && SECURITY_LOG_LIMIT === 50);
  const sb = read("lib/supabase.ts");
  check("Dane: klucz secret, logi 50, alerty i tokeny od północy czasu polskiego", /export async function loadSecurityDashboard[^]*getSupabase\(\)[^]*warsawDay\(now\)\.start[^]*\.limit\(SECURITY_LOG_LIMIT\)/.test(sb));
  // Lekcja 11: link „Panel” (wspólne menu: Dashboard, Użytkownicy, Bezpieczeństwo) zamiast „Bezpieczeństwo”.
  check("Link „Panel” w menu tylko dla administratora", /\{isAdmin && \(\s*<Link href="\/admin\/dashboard"/.test(read("app/chat.tsx")) && read("app/admin/admin-nav.tsx").includes('"/admin/security"'));
  check("AGENTS.md: zasady api_usage, security_events i panelu", /security_events/.test(read("AGENTS.md")) && /\/admin\/security/.test(read("AGENTS.md")));
  check(".env.example: DAILY_TOKEN_LIMIT (bez wartości)", /^DAILY_TOKEN_LIMIT=$/m.test(read(".env.example")));
}

console.log(`\nWynik: ${ok} zaliczonych, ${bad} niezaliczonych.`);
process.exit(bad === 0 ? 0 : 1);
