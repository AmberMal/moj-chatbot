// Lekcja 10, Warsztat 2 (warstwa 3): limit wywołań modelu i płatnych usług na zalogowaną osobę.
// JEDNA funkcja (checkRateLimit) – wywoływana w każdym miejscu, gdzie użytkownik uruchamia model albo płatną usługę:
// rozmowa, analiza, obraz (także z narzędzia agenta), misje, triage, dodawanie dokumentów, podsumowanie na Dashboardzie.
// Zawsze zaraz po sprawdzeniu logowania, przed walidacją – więc odrzucona próba ataku też zużywa limit.
// Licznik: tabela api_usage (RLS bez polityk) – czyta ją i zapisuje tylko serwer kluczem secret (wyjątek w AGENTS.md).
// Cron i webhook tego limitu nie mają – chroni je sekret.
// Ten plik nie łączy się sam z bazą: połączenie (klucz secret) daje lib/supabase.ts → rateLimitFor().
import type { SupabaseClient } from "@supabase/supabase-js";

export const DEFAULT_RATE_LIMIT_PER_HOUR = 50;
// Lekcja 10, Warsztat 3: dzienny limit tokenów na osobę (DAILY_TOKEN_LIMIT; brak → 10 000). Dzień od północy czasu polskiego.
export const DEFAULT_DAILY_TOKEN_LIMIT = 10_000;
export const DAILY_LIMIT_TIME_ZONE = "Europe/Warsaw";
export const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;

export const RATE_LIMIT_ENDPOINTS = ["czat", "analiza", "obraz", "misje", "triage", "baza-wiedzy", "dashboard"] as const;
export type RateLimitEndpoint = (typeof RATE_LIMIT_ENDPOINTS)[number];

export type RateLimitUser = { id: string; email: string };
// Lekcja 10, Warsztat 3: zapis zużycia w wierszu api_usage tego wywołania (model + tokeny z AI SDK, sumowane
// ze wszystkich wywołań modelu w tym zapytaniu – np. kroki rozmowy, dwa kroki misji, każdy mail w triage).
export type TokenUsage = { model?: string | null; inputTokens?: number; outputTokens?: number };
export type UsageRecorder = { add(usage: TokenUsage): Promise<void> };

export type RateLimitDecision =
  | { ok: true; used: number; limit: number; usage?: UsageRecorder }
  | { ok: false; status: 403 | 429 | 503; message: string; retryMinutes?: number; kind?: "godzinowy" | "dzienny" | "konto zablokowane" };

export const RATE_LIMIT_MESSAGES = {
  // Lekcja 11, Warsztat 2: konto zablokowane przez administratora (/admin/users).
  blocked: "To konto jest zablokowane. Skontaktuj się z Amber Security Systems Ltd.",
  tooMany: (limit: number, minutes: number) =>
    `Osiągnięto limit ${limit} zapytań na godzinę. Spróbuj ponownie za ${minutes} ${minutesWord(minutes)}.`,
  unavailable: "Nie mogę teraz sprawdzić limitu zapytań, więc nie wykonam tego zadania. Spróbuj ponownie za chwilę.",
  dailyTokens: (limit: number, hours: number, minutes: number) =>
    `Dzienny limit ${limit.toLocaleString("pl-PL")} tokenów się skończył. Odnowi się o północy czasu polskiego ` +
    `(za ${hours > 0 ? `${hours} godz. ` : ""}${minutes} min).`,
};

// Próg ze zmiennej DAILY_TOKEN_LIMIT (liczba całkowita ≥ 1); brak albo zła wartość → 10 000.
export function readDailyTokenLimit(env: Record<string, string | undefined> = process.env): number {
  const raw = env.DAILY_TOKEN_LIMIT?.trim().replace(/[\s_]/g, "");
  if (!raw || !/^\d+$/.test(raw)) return DEFAULT_DAILY_TOKEN_LIMIT;
  const value = Number(raw);
  return value >= 1 ? value : DEFAULT_DAILY_TOKEN_LIMIT;
}

// Początek dzisiejszego dnia w Polsce (północ Europe/Warsaw) jako chwila w czasie i ile zostało do następnej północy.
export function warsawDay(now: Date): { start: Date; msToMidnight: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: DAILY_LIMIT_TIME_ZONE, hour12: false, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(now).map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  const sinceMidnight =
    ((Number(parts.hour) % 24) * 3600 + Number(parts.minute) * 60 + Number(parts.second)) * 1000 + now.getUTCMilliseconds();
  const start = new Date(now.getTime() - sinceMidnight);
  return { start, msToMidnight: 24 * 3600 * 1000 - sinceMidnight };
}

function minutesWord(n: number): string {
  if (n === 1) return "minutę";
  const last = n % 10;
  const lastTwo = n % 100;
  return last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? "minuty" : "minut";
}

// Próg ze zmiennej RATE_LIMIT_PER_HOUR (liczba całkowita ≥ 1); brak albo zła wartość → 50.
export function readRateLimit(env: Record<string, string | undefined> = process.env): number {
  const raw = env.RATE_LIMIT_PER_HOUR?.trim();
  if (!raw || !/^\d+$/.test(raw)) return DEFAULT_RATE_LIMIT_PER_HOUR;
  const value = Number(raw);
  return value >= 1 ? value : DEFAULT_RATE_LIMIT_PER_HOUR;
}

// Dostęp do licznika (w aplikacji: Supabase kluczem secret; w testach: udawana tabela).
export type UsageDb = {
  // Liczba wierszy tej osoby od `since` i najstarszy z nich (do policzenia, za ile minut zwolni się miejsce).
  countSince(userId: string, since: Date): Promise<{ count: number; oldest: Date | null }>;
  insert(row: { user_id: string; user_email: string; endpoint: string; model: string | null }): Promise<number | null>;
  // Lekcja 10, Warsztat 3: suma tokenów (wejście + wyjście) tej osoby od `since` i uzupełnienie wiersza po wywołaniu.
  tokensSince?(userId: string, since: Date): Promise<number>;
  updateUsage?(id: number, values: { model: string | null; input_tokens: number; output_tokens: number }): Promise<void>;
};

export function createSupabaseUsageDb(client: SupabaseClient): UsageDb {
  return {
    async countSince(userId, since) {
      const { data, count, error } = await client
        .from("api_usage")
        .select("created_at", { count: "exact" })
        .eq("user_id", userId)
        .gte("created_at", since.toISOString())
        .order("created_at", { ascending: true })
        .limit(1);
      if (error) throw new Error(`api_usage (odczyt)${error.code ? ` [${error.code}]` : ""}: ${error.message}`);
      const first = (data ?? [])[0] as { created_at?: unknown } | undefined;
      const oldest = first && typeof first.created_at === "string" ? new Date(first.created_at) : null;
      return { count: count ?? 0, oldest };
    },
    async insert(row) {
      // Tokeny 0 (wartości domyślne tabeli) – uzupełnia je updateUsage po wywołaniu modelu.
      const { data, error } = await client.from("api_usage").insert(row).select("id").single();
      if (error) throw new Error(`api_usage (zapis)${error.code ? ` [${error.code}]` : ""}: ${error.message}`);
      return data && typeof (data as { id?: unknown }).id === "number" ? (data as { id: number }).id : null;
    },
    async tokensSince(userId, since) {
      const { data, error } = await client
        .from("api_usage")
        .select("input_tokens, output_tokens")
        .eq("user_id", userId)
        .gte("created_at", since.toISOString())
        .limit(10_000);
      if (error) throw new Error(`api_usage (tokeny)${error.code ? ` [${error.code}]` : ""}: ${error.message}`);
      return (data ?? []).reduce(
        (sum, row) => sum + (Number((row as { input_tokens?: unknown }).input_tokens) || 0) + (Number((row as { output_tokens?: unknown }).output_tokens) || 0),
        0,
      );
    },
    async updateUsage(id, values) {
      const { error } = await client.from("api_usage").update(values).eq("id", id);
      if (error) throw new Error(`api_usage (tokeny)${error.code ? ` [${error.code}]` : ""}: ${error.message}`);
    },
  };
}

export async function checkRateLimit(
  user: RateLimitUser | null,
  endpoint: RateLimitEndpoint,
  options: {
    db: UsageDb | null;
    limit?: number;
    dailyTokenLimit?: number;
    now?: Date;
    model?: string | null;
    // Lekcja 11, Warsztat 2: blokada konta działa od razu – sprawdzana tu, przed licznikiem. Błąd sprawdzenia → odmowa.
    isBlocked?: (userId: string) => Promise<boolean>;
  },
): Promise<RateLimitDecision> {
  const unavailable = { ok: false, status: 503, message: RATE_LIMIT_MESSAGES.unavailable } as const;
  // Bez zalogowanej osoby nie ma czego liczyć – endpoint i tak zwraca wcześniej 401. Na wszelki wypadek: odmowa.
  if (!user || !user.id) return unavailable;
  const db = options.db ?? null;
  // Licznika nie da się odczytać → odmawiamy (nie przepuszczamy bez limitu).
  if (!db) {
    console.error("[Amber] limit zapytań: brak połączenia z bazą (SUPABASE_URL / SUPABASE_SECRET_KEY).");
    return unavailable;
  }
  const limit = options.limit ?? readRateLimit();
  const now = options.now ?? new Date();
  try {
    if (options.isBlocked && (await options.isBlocked(user.id))) {
      console.warn(`[Amber] konto zablokowane: odmowa (${endpoint}).`);
      return { ok: false, status: 403, message: RATE_LIMIT_MESSAGES.blocked, kind: "konto zablokowane" };
    }
    const { count, oldest } = await db.countSince(user.id, new Date(now.getTime() - RATE_LIMIT_WINDOW_MS));
    if (count >= limit) {
      const freeAt = oldest ? oldest.getTime() + RATE_LIMIT_WINDOW_MS : now.getTime() + RATE_LIMIT_WINDOW_MS;
      const minutes = Math.max(1, Math.ceil((freeAt - now.getTime()) / 60_000));
      console.warn(`[Amber] limit zapytań: odmowa (${endpoint}, ${count}/${limit} w ostatniej godzinie).`);
      return { ok: false, status: 429, message: RATE_LIMIT_MESSAGES.tooMany(limit, minutes), retryMinutes: minutes, kind: "godzinowy" };
    }
    // Warsztat 3: dzienny limit tokenów – osobno od limitu godzinowego, dzień od północy czasu polskiego.
    if (db.tokensSince) {
      const dailyLimit = options.dailyTokenLimit ?? readDailyTokenLimit();
      const day = warsawDay(now);
      const tokens = await db.tokensSince(user.id, day.start);
      if (tokens >= dailyLimit) {
        const totalMinutes = Math.max(1, Math.ceil(day.msToMidnight / 60_000));
        console.warn(`[Amber] limit dzienny: odmowa (${endpoint}, ${tokens}/${dailyLimit} tokenów dziś).`);
        return {
          ok: false,
          status: 429,
          message: RATE_LIMIT_MESSAGES.dailyTokens(dailyLimit, Math.floor(totalMinutes / 60), totalMinutes % 60),
          retryMinutes: totalMinutes,
          kind: "dzienny",
        };
      }
    }
    const id = await db.insert({ user_id: user.id, user_email: user.email, endpoint, model: options.model ?? null });
    return { ok: true, used: count + 1, limit, ...(id !== null && db.updateUsage ? { usage: createUsageRecorder(db, id) } : {}) };
  } catch (error) {
    const details = error instanceof Error ? error.message : String(error);
    console.error(`[Amber] limit zapytań: błąd licznika (${endpoint}): ${details.slice(0, 200)}`);
    return unavailable;
  }
}

// Sesja z getApiSession() ({ token = id użytkownika, email }) albo użytkownik z getCurrentUser() ({ id, email }).
export function rateLimitUserFrom(session: unknown): RateLimitUser | null {
  if (typeof session !== "object" || session === null) return null;
  const s = session as { id?: unknown; token?: unknown; email?: unknown };
  const id = typeof s.id === "string" ? s.id : typeof s.token === "string" ? s.token : "";
  return id ? { id, email: typeof s.email === "string" ? s.email : "" } : null;
}

// Gotowa odpowiedź z odmową: JSON { komunikat } (misje, triage, baza wiedzy) albo zwykły tekst (czat – useChat
// pokazuje treść odpowiedzi jako komunikat błędu).
export function rateLimitResponse(decision: Extract<RateLimitDecision, { ok: false }>, format: "json" | "text" = "json"): Response {
  const headers: Record<string, string> = decision.retryMinutes ? { "Retry-After": String(decision.retryMinutes * 60) } : {};
  if (format === "text") {
    return new Response(decision.message, { status: decision.status, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
  }
  return Response.json({ komunikat: decision.message }, { status: decision.status, headers });
}

// Sumuje zużycie z kolejnych wywołań modelu w jednym zapytaniu i zapisuje sumę w wierszu api_usage (po kolei,
// więc ostatni zapis ma pełną sumę). Błąd zapisu tokenów nie psuje odpowiedzi – tylko wpis w logu.
export function createUsageRecorder(db: UsageDb, id: number): UsageRecorder {
  let input = 0;
  let output = 0;
  let model: string | null = null;
  let chain: Promise<void> = Promise.resolve();
  return {
    add(usage) {
      input += Number.isFinite(usage.inputTokens) ? Number(usage.inputTokens) : 0;
      output += Number.isFinite(usage.outputTokens) ? Number(usage.outputTokens) : 0;
      if (usage.model) model = usage.model.slice(0, 120);
      const values = { model, input_tokens: input, output_tokens: output };
      chain = chain
        .then(() => db.updateUsage?.(id, values))
        .catch((error: unknown) => {
          const details = error instanceof Error ? error.message : String(error);
          console.error(`[Amber] api_usage – nie zapisano tokenów: ${details.slice(0, 200)}`);
        });
      return chain;
    },
  };
}
