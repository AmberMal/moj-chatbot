// Lekcja 10, Warsztat 3 (Standard): sprawdzenie dostępu do panelu bezpieczeństwa na DZIAŁAJĄCYM serwerze.
// Lekcja 11, Warsztat 2 (Standard): także /admin/dashboard (7 i 30 dni) i /admin/users – strona i dane.
// 1) Bez logowania: /admin/security → przekierowanie na /login.
// 2) Tymczasowe ZWYKŁE konto (spoza ADMIN_EMAILS): /admin/security → „Brak dostępu”, bez danych panelu.
// 3) Dane panelu (tabele api_usage i security_events) kluczem publicznym – bez logowania i jako zwykłe konto – 0 wierszy.
// Tymczasowe konto jest usuwane na końcu. Wartości z .env.local NIE są wypisywane.
// Uruchamianie (okno poleceń, serwer działa): node scripts/check-admin-access.mjs
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

process.loadEnvFile(".env.local");
const BASE = process.argv[2] ?? "http://localhost:3000";
const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SB_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const SB_SECRET = process.env.SUPABASE_SECRET_KEY;
if (!SB_URL || !SB_KEY || !SB_SECRET) {
  console.log("Brak zmiennych Supabase w .env.local (NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY).");
  process.exit(1);
}

// Strony panelu i znaki, po których poznać dane (kafelki, wykresy, tabela kont, logi, top, alerty).
const PANEL_PAGES = ["/admin/security", "/admin/dashboard", "/admin/dashboard?okres=30", "/admin/users"];
const DATA_MARKERS = ["Top użytkowników", "Logi –", "Przekroczone limity", "admin-value", "admin-chart", "admin-table", "Wszystkich kont", "Zablokowane próby"];

let ok = 0, bad = 0;
const check = (name, cond, extra = "") => { if (cond) { ok++; console.log(`✅ ${name}`); } else { bad++; console.log(`❌ NIE: ${name} ${extra}`); } };

try {
  await fetch(`${BASE}/login`, { redirect: "manual" });
} catch {
  console.log(`Serwer ${BASE} nie odpowiada. Uruchom „npm run dev” w oknie serwera i spróbuj ponownie.`);
  process.exit(1);
}

// 1. Bez logowania
{
  for (const page of PANEL_PAGES) {
    const r = await fetch(`${BASE}${page}`, { redirect: "manual" });
    const location = r.headers.get("location") ?? "";
    check(`Bez logowania: ${page} → przekierowanie na /login`, r.status >= 300 && r.status < 400 && location.includes("/login"), `${r.status} ${location}`);
  }
  const anon = createClient(SB_URL, SB_KEY, { auth: { persistSession: false } });
  for (const table of ["api_usage", "security_events"]) {
    const { data, error } = await anon.from(table).select("*").limit(5);
    check(`Bez logowania, klucz publiczny: ${table} – 0 wierszy`, (data ?? []).length === 0, error ? `(błąd: ${error.code})` : `(${(data ?? []).length} wierszy)`);
  }
}

// 2–3. Tymczasowe zwykłe konto
const jar = new Map();
const browser = createServerClient(SB_URL, SB_KEY, {
  cookies: {
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    setAll: (list) => list.forEach(({ name, value, options }) => (value && options?.maxAge !== 0 ? jar.set(name, value) : jar.delete(name))),
  },
});
const admin = createClient(SB_URL, SB_SECRET, { auth: { persistSession: false, autoRefreshToken: false } });
const email = `amber.kurs.test.panel.${Date.now()}@gmail.com`;
let userId = null;
try {
  const { data, error } = await browser.auth.signUp({ email, password: `Test-${randomUUID()}` });
  if (error || !data.session) throw new Error(`Nie udało się założyć konta testowego: ${error?.code ?? "brak sesji"}`);
  userId = data.user.id;
  const cookie = [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
  for (const page of PANEL_PAGES) {
    const r = await fetch(`${BASE}${page}`, { redirect: "manual", headers: { cookie } });
    const html = await r.text();
    check(`Zwykłe konto: ${page} → „Brak dostępu”`, r.status === 200 && html.includes("Brak dostępu"), String(r.status));
    check(`Zwykłe konto: ${page} – na stronie NIE ma danych panelu`, !DATA_MARKERS.some((m) => html.includes(m)), DATA_MARKERS.filter((m) => html.includes(m)).join(", "));
  }
  for (const table of ["api_usage", "security_events"]) {
    const { data, error } = await browser.from(table).select("*").limit(5);
    check(`Zwykłe konto, klucz publiczny: ${table} – 0 wierszy`, (data ?? []).length === 0, error ? `(błąd: ${error.code})` : `(${(data ?? []).length} wierszy)`);
  }
} catch (error) {
  bad++;
  console.log(`❌ ${error instanceof Error ? error.message : String(error)}`);
} finally {
  if (userId) {
    // Usunięcie konta testowego (jego wpisy w api_usage / security_events usuwa baza: on delete cascade / set null).
    const { error } = await admin.auth.admin.deleteUser(userId);
    console.log(error ? `⚠️ Nie udało się usunąć konta testowego (${error.code}) – usuń je w Supabase → Authentication.` : "Konto testowe usunięte.");
  }
}

console.log(`\nWynik: ${ok} zaliczonych, ${bad} niezaliczonych.`);
process.exit(bad === 0 ? 0 : 1);
