// Lekcja 10, Warsztat 3 (Standard): limit dzienny bez modelu i bez bazy (udawana tabela api_usage, zegar ustawiany ręcznie),
// panel: od kiedy liczony jest dzień, ile do odnowienia, alert 80%, dostęp tylko dla administratora.
// Bez nowych bibliotek. Uruchamianie: node --experimental-strip-types scripts/test-amber-daily-standard.mjs
import { readFileSync } from "node:fs";
import { checkRateLimit, readDailyTokenLimit, warsawDay } from "../lib/amber-rate-limit.ts";
import { buildNearLimit, buildTopUsers, dayInfo } from "../lib/amber-security-dashboard.ts";

let ok = 0, bad = 0;
const check = (name, cond, extra = "") => { if (cond) { ok++; console.log(`✅ ${name}`); } else { bad++; console.log(`❌ NIE: ${name} ${extra}`); } };
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const quiet = async (fn) => { const w = console.warn; console.warn = () => {}; try { return await fn(); } finally { console.warn = w; } };

function fakeUsage() {
  const db = { rows: [], nextId: 1 };
  db.countSince = async (userId, since) => {
    const mine = db.rows.filter((r) => r.user_id === userId && r.created_at >= since).sort((a, b) => a.created_at - b.created_at);
    return { count: mine.length, oldest: mine[0]?.created_at ?? null };
  };
  db.tokensSince = async (userId, since) => db.rows.filter((r) => r.user_id === userId && r.created_at >= since).reduce((s, r) => s + r.input_tokens + r.output_tokens, 0);
  db.insert = async (row) => { const id = db.nextId++; db.rows.push({ id, ...row, input_tokens: 0, output_tokens: 0, created_at: new Date(db.now) }); return id; };
  db.updateUsage = async (id, v) => { Object.assign(db.rows.find((r) => r.id === id), v); };
  return db;
}
const A = { id: "konto-a", email: "a@example.com" };
const LIMIT = readDailyTokenLimit({}); // bez DAILY_TOKEN_LIMIT → 10 000

console.log("\n=== 1. Wczoraj się nie liczy, przy 10 000 kolejne wywołanie odrzucone ===");
{
  const db = fakeUsage();
  // Wczoraj 22:30 czasu polskiego (21:30 UTC) – 9 000 tokenów.
  db.now = new Date("2026-12-02T21:30:00Z");
  const y = await checkRateLimit(A, "czat", { db, limit: 50, dailyTokenLimit: LIMIT, now: db.now });
  await y.usage.add({ model: "m", inputTokens: 8500, outputTokens: 500 });
  // Dziś 00:30 czasu polskiego (23:30 UTC poprzedniego dnia) – nowy dzień.
  db.now = new Date("2026-12-02T23:30:00Z");
  const t1 = await checkRateLimit(A, "czat", { db, limit: 50, dailyTokenLimit: LIMIT, now: db.now });
  check(`Próg domyślny = ${LIMIT}`, LIMIT === 10000);
  check("Zużycie z wczoraj (9 000) NIE liczy się do dzisiejszego limitu – dziś przechodzi", t1.ok);
  await t1.usage.add({ model: "m", inputTokens: 9000, outputTokens: 999 }); // dziś 9 999
  db.now = new Date("2026-12-03T08:00:00Z");
  const t2 = await checkRateLimit(A, "czat", { db, limit: 50, dailyTokenLimit: LIMIT, now: db.now });
  check("9 999 tokenów dziś (< 10 000) – kolejne wywołanie przechodzi", t2.ok);
  await t2.usage.add({ model: "m", inputTokens: 1, outputTokens: 0 }); // dziś dokładnie 10 000
  const t3 = await quiet(() => checkRateLimit(A, "czat", { db, limit: 50, dailyTokenLimit: LIMIT, now: db.now }));
  check("Przy 10 000 tokenów kolejne wywołanie → odrzucone (429, limit dzienny)", !t3.ok && t3.status === 429 && t3.kind === "dzienny");
  console.log(`   Wynik: wczoraj 9 000 → dziś przechodzi; 9 999 → przechodzi; 10 000 → ${t3.ok ? "przeszło" : `odrzucone (${t3.status}, ${t3.kind})`}`);
  check("Wywołań dziś tylko 3 (do 50/h daleko) – to limit dzienny, nie godzinowy", db.rows.filter((r) => r.created_at >= warsawDay(db.now).start).length === 2);
}

console.log("\n=== 2. Panel: dzień, odnowienie, alert 80% ===");
{
  const d = warsawDay(new Date("2026-12-03T20:10:00Z")); // 21:10 w Polsce
  const info = dayInfo(d.start, d.msToMidnight);
  check("Dzień od 03.12.2026, 00:00 czasu polskiego (02.12, 23:00 w Londynie)", info.start === "03.12.2026, 00:00" && info.startLondon === "02.12, 23:00", JSON.stringify(info));
  check("Do odnowienia: 2 godz. 50 min", info.left === "2 godz. 50 min", info.left);
  const top = buildTopUsers([
    { user_email: "a@x", input_tokens: 7000, output_tokens: 1000 }, // 8 000 = 80%
    { user_email: "b@x", input_tokens: 7000, output_tokens: 900 }, // 7 900 = 79%
    { user_email: "c@x", input_tokens: 12000, output_tokens: 0 }, // 120%
  ], 100);
  const near = buildNearLimit(top, 10000);
  check("Alert 80%: konto z 8 000 / 10 000 jest, z 7 900 nie ma; 120% oznaczone", near.length === 2 && near[0].email === "c@x" && near[0].percent === 120 && near[1].email === "a@x" && near[1].percent === 80 && !near.some((n) => n.email === "b@x"));
  const page = read("app/admin/security/page.tsx");
  check("Panel pokazuje od kiedy dzień i kiedy odnowi się limit", /Bieżący dzień liczony od/.test(page) && /odnowi się za/.test(page) && /dayInfo\(day\.start, day\.msToMidnight\)/.test(page));
  check("Panel: alert 80% liczony ze wszystkich dzisiejszych wierszy", /buildNearLimit\(buildTopUsers\(todayUsage, Number\.MAX_SAFE_INTEGER\), dailyLimit\)/.test(page));
}

console.log("\n=== 3. Dostęp: strona i dane tylko dla administratora ===");
{
  const page = read("app/admin/security/page.tsx");
  const iUser = page.indexOf("await getCurrentUser()"), iRedirect = page.indexOf('redirect(loginUrl("/admin/security"))'), iAdmin = page.indexOf("isAdminEmail(user.email)"), iLoad = page.indexOf("await loadSecurityDashboard()");
  check("Niezalogowany → przekierowanie na /login, zanim cokolwiek zostanie odczytane", iUser > 0 && iUser < iRedirect && iRedirect < iLoad);
  check("Konto spoza ADMIN_EMAILS → „Brak dostępu”, zanim odczytamy dane", iAdmin > 0 && iAdmin < iLoad);
  // Dane panelu: tylko serwer, tylko z tej strony – bez endpointu /api, który mógłby je oddać komuś innemu.
  const { execSync } = await import("node:child_process");
  const users = execSync("grep -rlE \"loadSecurityDashboard\\(\" app lib || true", { cwd: new URL("..", import.meta.url).pathname }).toString().trim().split("\n").filter(Boolean).sort();
  check("loadSecurityDashboard używany tylko w lib/supabase.ts i na stronie panelu (brak endpointu /api)", JSON.stringify(users) === JSON.stringify(["app/admin/security/page.tsx", "lib/supabase.ts"]), JSON.stringify(users));
  const apiSecurity = execSync("grep -rlE \"from\\(\\\"(security_events|api_usage)\" app/api || true", { cwd: new URL("..", import.meta.url).pathname }).toString().trim();
  check("Żaden endpoint /api nie czyta security_events ani api_usage wprost", apiSecurity === "", apiSecurity);
  check("Tabele: RLS włączony, bez polityk (tylko klucz secret)", /alter table public\.api_usage enable row level security;/.test(read("baza.sql")) && /alter table public\.security_events enable row level security;/.test(read("baza.sql")) && !/create policy[^;]*(api_usage|security_events)/.test(read("baza.sql")));
  check("Skrypt do sprawdzenia na działającym serwerze: scripts/check-admin-access.mjs", /\/admin\/security/.test(read("scripts/check-admin-access.mjs")));
}

console.log(`\nWynik: ${ok} zaliczonych, ${bad} niezaliczonych.`);
process.exit(bad === 0 ? 0 : 1);
