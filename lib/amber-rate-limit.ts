// Lekcja 10, Warsztat 2 (warstwa 3): limit wywołań modelu i płatnych usług na zalogowaną osobę.
// JEDNA funkcja (checkRateLimit) – wywoływana w każdym miejscu, gdzie użytkownik uruchamia model albo płatną usługę:
// rozmowa, analiza, obraz (także z narzędzia agenta), misje, triage, dodawanie dokumentów, podsumowanie na Dashboardzie.
// Zawsze zaraz po sprawdzeniu logowania, przed walidacją – więc odrzucona próba ataku też zużywa limit.
// Licznik: tabela api_usage (RLS bez polityk) – czyta ją i zapisuje tylko serwer kluczem secret (wyjątek w AGENTS.md).
// Cron i webhook tego limitu nie mają – chroni je sekret.
// Ten plik nie łączy się sam z bazą: połączenie (klucz secret) daje lib/supabase.ts → rateLimitFor().
import type { SupabaseClient } from "@supabase/supabase-js";

export const DEFAULT_RATE_LIMIT_PER_HOUR = 50;
export const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;

export const RATE_LIMIT_ENDPOINTS = ["czat", "analiza", "obraz", "misje", "triage", "baza-wiedzy", "dashboard"] as const;
export type RateLimitEndpoint = (typeof RATE_LIMIT_ENDPOINTS)[number];

export type RateLimitUser = { id: string; email: string };
export type RateLimitDecision =
  | { ok: true; used: number; limit: number }
  | { ok: false; status: 429 | 503; message: string; retryMinutes?: number };

export const RATE_LIMIT_MESSAGES = {
  tooMany: (limit: number, minutes: number) =>
    `Osiągnięto limit ${limit} zapytań na godzinę. Spróbuj ponownie za ${minutes} ${minutesWord(minutes)}.`,
  unavailable: "Nie mogę teraz sprawdzić limitu zapytań, więc nie wykonam tego zadania. Spróbuj ponownie za chwilę.",
};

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
  insert(row: { user_id: string; user_email: string; endpoint: string; model: string | null }): Promise<void>;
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
      // Tokeny na razie 0 (wartości domyślne tabeli).
      const { error } = await client.from("api_usage").insert(row);
      if (error) throw new Error(`api_usage (zapis)${error.code ? ` [${error.code}]` : ""}: ${error.message}`);
    },
  };
}

export async function checkRateLimit(
  user: RateLimitUser | null,
  endpoint: RateLimitEndpoint,
  options: { db: UsageDb | null; limit?: number; now?: Date; model?: string | null },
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
    const { count, oldest } = await db.countSince(user.id, new Date(now.getTime() - RATE_LIMIT_WINDOW_MS));
    if (count >= limit) {
      const freeAt = oldest ? oldest.getTime() + RATE_LIMIT_WINDOW_MS : now.getTime() + RATE_LIMIT_WINDOW_MS;
      const minutes = Math.max(1, Math.ceil((freeAt - now.getTime()) / 60_000));
      console.warn(`[Amber] limit zapytań: odmowa (${endpoint}, ${count}/${limit} w ostatniej godzinie).`);
      return { ok: false, status: 429, message: RATE_LIMIT_MESSAGES.tooMany(limit, minutes), retryMinutes: minutes };
    }
    await db.insert({ user_id: user.id, user_email: user.email, endpoint, model: options.model ?? null });
    return { ok: true, used: count + 1, limit };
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
