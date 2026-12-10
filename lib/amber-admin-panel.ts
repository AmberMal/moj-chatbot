// Lekcja 11, Warsztat 2: liczenie danych panelu administratora (/admin/dashboard i /admin/users).
// Czyste funkcje – bez bazy (dane przekazuje lib/supabase.ts PO sprawdzeniu ADMIN_EMAILS). Testy: scripts/test-amber-admin-panel.mjs.
// Bez treści rozmów: tylko daty, liczby, e-maile kont i rodzaje zdarzeń.

export const PANEL_DAYS = 7;
export const PANEL_TIME_ZONE = "Europe/Warsaw"; // tak samo jak dzień limitów (lib/amber-rate-limit.ts)
const DAY_MS = 24 * 3600 * 1000;

export type UsageRow = { created_at: string; user_id: string | null; model: string | null; input_tokens: number | null; output_tokens: number | null; endpoint?: string | null };
export type ConversationRow = { created_at: string; user_id: string | null };
export type EventRow = { created_at: string; user_id: string | null; kind: string };
export type AuthUserRow = {
  id: string;
  email: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  banned_until: string | null;
};
export type CostEstimator = (model: string | null, inputTokens: number, outputTokens: number) => number | null;

// Dzień kalendarzowy w czasie polskim, np. „2026-12-10”.
export function dayKey(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: PANEL_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// Ostatnie `days` dni (najstarszy pierwszy, dziś ostatni) – każdy dzień, także bez danych.
export function lastDays(now: Date, days = PANEL_DAYS): string[] {
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const key = dayKey(new Date(now.getTime() - i * DAY_MS));
    if (!keys.includes(key)) keys.push(key);
  }
  // Przy zmianie czasu (doba 23/25 h) mogłoby wyjść o jeden dzień za mało – dobieramy brakujący z przodu.
  let back = days;
  while (keys.length < days) {
    const key = dayKey(new Date(now.getTime() - back * DAY_MS));
    if (!keys.includes(key)) keys.unshift(key);
    back++;
  }
  return keys;
}

// Etykieta dnia na wykresie: „10.12”.
export function dayLabel(key: string): string {
  const [, m, d] = key.split("-");
  return `${d}.${m}`;
}

export type DayPoint = { day: string; label: string; users: number; conversations: number; inputTokens: number; outputTokens: number; tokens: number; cost: number | null; unknownCostCalls: number };
export type PanelMetrics = {
  days: string[];
  series: DayPoint[];
  activeUsers: number;
  totalAccounts: number | null;
  conversations: number;
  inputTokens: number;
  outputTokens: number;
  tokens: number;
  cost: number | null; // null = „brak danych” (żadnego wywołania o znanej cenie)
  calls: number;
  unknownCostCalls: number;
  // W2 Dla szybkich: z czego klienci korzystają najczęściej (kolumna endpoint w api_usage), od największej liczby.
  endpoints: { endpoint: string; label: string; count: number }[];
  // W2 Dla szybkich: szacunkowy koszt jednej rozmowy = koszt / rozmowy; null = „brak danych”.
  costPerConversation: number | null;
};

// Nazwy funkcji po polsku (wartości kolumny endpoint – lib/amber-rate-limit.ts, RATE_LIMIT_ENDPOINTS).
export const ENDPOINT_LABELS: Record<string, string> = {
  czat: "Czat",
  analiza: "Analiza JSON",
  obraz: "Generowanie obrazów",
  misje: "Misje",
  triage: "Triage maili",
  "baza-wiedzy": "Baza wiedzy (dokumenty)",
  dashboard: "Dashboard podróży",
};

const n = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

// Wywołanie bez modelu i bez tokenów (np. odmowa przed modelem) nic nie kosztowało → 0, nie „nieznane”.
function callCost(row: UsageRow, estimate: CostEstimator): number | null {
  const input = n(row.input_tokens);
  const output = n(row.output_tokens);
  if (!row.model && input === 0 && output === 0) return 0;
  return estimate(row.model, input, output);
}

export function buildMetrics(
  input: { usage: UsageRow[]; conversations: ConversationRow[]; totalAccounts: number | null },
  now: Date,
  estimate: CostEstimator,
  days = PANEL_DAYS,
): PanelMetrics {
  const keys = lastDays(now, days);
  const inRange = new Set(keys);
  const series: DayPoint[] = keys.map((day) => ({
    day, label: dayLabel(day), users: 0, conversations: 0, inputTokens: 0, outputTokens: 0, tokens: 0, cost: null, unknownCostCalls: 0,
  }));
  const byDay = new Map(series.map((p) => [p.day, p]));
  const usersByDay = new Map<string, Set<string>>();
  const allUsers = new Set<string>();
  let knownCostCalls = 0;
  let calls = 0;
  const endpointCounts = new Map<string, number>();

  for (const row of input.usage) {
    const key = dayKey(row.created_at);
    if (!inRange.has(key)) continue;
    const point = byDay.get(key)!;
    calls++;
    if (row.user_id) {
      allUsers.add(row.user_id);
      if (!usersByDay.has(key)) usersByDay.set(key, new Set());
      usersByDay.get(key)!.add(row.user_id);
    }
    const endpoint = row.endpoint?.trim() || "inne";
    endpointCounts.set(endpoint, (endpointCounts.get(endpoint) ?? 0) + 1);
    point.inputTokens += n(row.input_tokens);
    point.outputTokens += n(row.output_tokens);
    const cost = callCost(row, estimate);
    if (cost === null) point.unknownCostCalls++;
    else {
      knownCostCalls++;
      point.cost = (point.cost ?? 0) + cost;
    }
  }
  for (const row of input.conversations) {
    const key = dayKey(row.created_at);
    if (inRange.has(key)) byDay.get(key)!.conversations++;
  }
  for (const p of series) {
    p.users = usersByDay.get(p.day)?.size ?? 0;
    p.tokens = p.inputTokens + p.outputTokens;
    // Dzień bez wywołań – koszt 0 (na wykresie zero, nie przerwa).
    if (p.cost === null && p.unknownCostCalls === 0) p.cost = 0;
  }
  const sum = (f: (p: DayPoint) => number) => series.reduce((a, p) => a + f(p), 0);
  const unknownCostCalls = sum((p) => p.unknownCostCalls);
  const cost = knownCostCalls > 0 || calls === 0 ? sum((p) => p.cost ?? 0) : null;
  const conversationsTotal = sum((p) => p.conversations);
  return {
    days: keys,
    series,
    activeUsers: allUsers.size,
    totalAccounts: input.totalAccounts,
    conversations: conversationsTotal,
    inputTokens: sum((p) => p.inputTokens),
    outputTokens: sum((p) => p.outputTokens),
    tokens: sum((p) => p.tokens),
    cost,
    calls,
    unknownCostCalls,
    endpoints: [...endpointCounts]
      .map(([endpoint, count]) => ({ endpoint, label: ENDPOINT_LABELS[endpoint] ?? endpoint, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    // Bez rozmów albo bez znanego kosztu nie da się policzyć – „brak danych”, nie zero.
    costPerConversation: cost !== null && conversationsTotal > 0 ? cost / conversationsTotal : null,
  };
}

// Początek najstarszego dnia okresu (do zapytań do bazy – z zapasem 1 dnia, dokładny podział robi dayKey).
export function periodStart(now: Date, days = PANEL_DAYS): Date {
  return new Date(now.getTime() - (days + 1) * DAY_MS);
}

export type UserRow = {
  id: string;
  email: string;
  createdAt: string;
  lastSignInAt: string | null;
  conversations: number;
  tokens7d: number;
  tokensToday: number;
  blockedAttempts: number;
  blocked: boolean;
  protected: boolean; // administrator z ADMIN_EMAILS – nie da się go zablokować
};

export function isBanned(bannedUntil: string | null | undefined, now: Date): boolean {
  if (!bannedUntil) return false;
  const t = new Date(bannedUntil).getTime();
  return Number.isFinite(t) && t > now.getTime();
}

// Zdarzenia, które są „zablokowaną próbą” tej osoby (bez blokad nadanych przez administratora).
export const BLOCKED_ATTEMPT_KINDS = [
  "odrzucone wejście",
  "odrzucony dokument",
  "zatrzymana odpowiedź",
  "limit godzinowy",
  "limit dzienny",
  "brak dostępu",
  "konto zablokowane",
];

export function buildUserRows(
  input: { users: AuthUserRow[]; conversations: ConversationRow[]; usage: UsageRow[]; events: EventRow[] },
  now: Date,
  isAdmin: (email: string | null) => boolean,
): UserRow[] {
  const today = dayKey(now);
  const week = new Set(lastDays(now));
  const rows = new Map<string, UserRow>();
  for (const u of input.users) {
    rows.set(u.id, {
      id: u.id,
      email: u.email ?? "(bez e-maila)",
      createdAt: u.created_at,
      lastSignInAt: u.last_sign_in_at,
      conversations: 0,
      tokens7d: 0,
      tokensToday: 0,
      blockedAttempts: 0,
      blocked: isBanned(u.banned_until, now),
      protected: isAdmin(u.email),
    });
  }
  for (const c of input.conversations) {
    const r = c.user_id ? rows.get(c.user_id) : undefined;
    if (r) r.conversations++;
  }
  for (const u of input.usage) {
    const r = u.user_id ? rows.get(u.user_id) : undefined;
    if (!r) continue;
    const key = dayKey(u.created_at);
    const t = n(u.input_tokens) + n(u.output_tokens);
    if (week.has(key)) r.tokens7d += t;
    if (key === today) r.tokensToday += t;
  }
  for (const e of input.events) {
    const r = e.user_id ? rows.get(e.user_id) : undefined;
    if (r && BLOCKED_ATTEMPT_KINDS.includes(e.kind)) r.blockedAttempts++;
  }
  // Domyślnie od największego zużycia z 7 dni.
  return [...rows.values()].sort((a, b) => b.tokens7d - a.tokens7d || a.email.localeCompare(b.email));
}

// Formatowanie liczb i kosztu po polsku.
export function formatNumber(value: number): string {
  return Math.round(value).toLocaleString("pl-PL");
}
export function formatCost(value: number | null): string {
  if (value === null) return "brak danych";
  if (value > 0 && value < 0.01) return "< $0,01";
  return `$${value.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Identyfikator konta przysłany z przeglądarki – tylko UUID (reszta odrzucona, zanim zapytamy bazę).
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

// Decyzja o blokadzie: kto, kogo – zanim cokolwiek zmienimy w Supabase.
export function blockDecision(
  admin: { id: string; email: string | null },
  target: { id: string; email: string | null } | null,
  isAdmin: (email: string | null) => boolean,
): { ok: true } | { ok: false; message: string } {
  if (!target) return { ok: false, message: "Nie znaleziono takiego konta." };
  if (target.id === admin.id) return { ok: false, message: "Nie możesz zablokować własnego konta." };
  if (isAdmin(target.email)) return { ok: false, message: "Nie można zablokować administratora (ADMIN_EMAILS)." };
  return { ok: true };
}
