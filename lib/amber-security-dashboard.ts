// Lekcja 10, Warsztat 3: dane panelu /admin/security – logi, alerty, top użytkowników według tokenów zużytych dziś.
// Ten plik tylko układa dane (bez bazy) – czyta je lib/supabase.ts → loadSecurityDashboard (klucz secret, po sprawdzeniu admina).

export const SECURITY_LOG_LIMIT = 50;
export const TOP_USERS_LIMIT = 10;
export const PANEL_TIME_ZONE = "Europe/Warsaw";

export type EventRow = { id: number; created_at: string; user_email: string | null; kind: string; reason: string };
export type UsageRow = { user_email: string | null; input_tokens: number | null; output_tokens: number | null };
export type Alert = { email: string; kinds: string[]; count: number; last: string };
export type TopUser = { email: string; tokens: number; input: number; output: number; calls: number };

// Czas polski, np. „03.12.2026, 21:01:05”.
export function formatWarsaw(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("pl-PL", {
    timeZone: PANEL_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).format(date);
}

// Alerty: kto dziś przekroczył limit (zdarzenia „limit godzinowy” / „limit dzienny” od północy czasu polskiego).
export function buildAlerts(todayEvents: EventRow[]): Alert[] {
  const byEmail = new Map<string, Alert>();
  for (const e of todayEvents) {
    if (e.kind !== "limit godzinowy" && e.kind !== "limit dzienny") continue;
    const email = e.user_email || "(bez e-maila)";
    const a = byEmail.get(email) ?? { email, kinds: [], count: 0, last: e.created_at };
    if (!a.kinds.includes(e.kind)) a.kinds.push(e.kind);
    a.count++;
    if (e.created_at > a.last) a.last = e.created_at;
    byEmail.set(email, a);
  }
  return [...byEmail.values()].sort((x, y) => (x.last < y.last ? 1 : -1));
}

// Top użytkowników: suma tokenów (wejście + wyjście) z api_usage od północy czasu polskiego.
export function buildTopUsers(todayUsage: UsageRow[], limit = TOP_USERS_LIMIT): TopUser[] {
  const byEmail = new Map<string, TopUser>();
  for (const row of todayUsage) {
    const email = row.user_email || "(bez e-maila)";
    const u = byEmail.get(email) ?? { email, tokens: 0, input: 0, output: 0, calls: 0 };
    const input = Number(row.input_tokens) || 0;
    const output = Number(row.output_tokens) || 0;
    u.input += input;
    u.output += output;
    u.tokens += input + output;
    u.calls++;
    byEmail.set(email, u);
  }
  return [...byEmail.values()].sort((x, y) => y.tokens - x.tokens || y.calls - x.calls).slice(0, limit);
}

// Lekcja 10, Warsztat 3 (Standard): alert „80% dziennego limitu” – konta, które dziś zużyły co najmniej 80% limitu.
export const NEAR_LIMIT_SHARE = 0.8;
export type NearLimit = { email: string; tokens: number; percent: number };
export function buildNearLimit(top: TopUser[], dailyLimit: number, share = NEAR_LIMIT_SHARE): NearLimit[] {
  if (!(dailyLimit > 0)) return [];
  return top
    .filter((u) => u.tokens >= dailyLimit * share)
    .map((u) => ({ email: u.email, tokens: u.tokens, percent: Math.floor((u.tokens / dailyLimit) * 100) }))
    .sort((a, b) => b.tokens - a.tokens);
}

// Od kiedy liczony jest bieżący dzień i ile zostało do odnowienia (dla nagłówka panelu).
export function dayInfo(start: Date, msToMidnight: number): { start: string; startLondon: string; left: string } {
  const minutes = Math.max(1, Math.ceil(msToMidnight / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const startLondon = new Intl.DateTimeFormat("pl-PL", {
    timeZone: "Europe/London", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(start);
  return { start: formatWarsaw(start.toISOString()).slice(0, -3), startLondon, left: `${h > 0 ? `${h} godz. ` : ""}${m} min` };
}
