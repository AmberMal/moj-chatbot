// Lekcja 5, Warsztat 2: połączenie z bazą Supabase – TYLKO po stronie serwera.
// Lekcja 7, Warsztat 2: rozmowy, wiadomości i profil – klientem ZALOGOWANEJ osoby (klucz publishable + sesja
// z ciasteczek), więc bazy pilnuje RLS („tylko własne wiersze”), a user_id wpisuje sama baza (auth.uid()).
// Lekcja 7, Warsztat 2 (Standard): baza wiedzy (documents, chunks, match_chunks) też osobno dla każdego konta –
// klientem zalogowanej osoby; match_chunks działa z uprawnieniami wywołującego, więc RLS zwraca tylko jej fragmenty.
// Klucz secret (SUPABASE_SECRET_KEY) omija RLS, dlatego nigdy nie może trafić do przeglądarki:
// ten plik importują wyłącznie pliki serwerowe (app/api/...), a nazwy zmiennych nie mają przedrostka NEXT_PUBLIC_.
// Brak zmiennych = null: czat działa dalej, tylko bez zapisu rozmów (wpis w logu serwera).

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  createConversationStore,
  createSupabaseConversationDb,
  type ConversationStore,
} from "./amber-conversations";
import { createProfileStore, createSupabaseProfileDb, type ProfileStore } from "./amber-profile";
import { createKnowledgeStore, createSupabaseKnowledgeDb, type KnowledgeStore } from "./amber-knowledge";
import { getEmbedder } from "./model";
import { createSearchKnowledgeTool, createSupabaseMatchChunks } from "./amber-knowledge-search";
import { createSupabaseNotesDb, type NotesDb } from "./amber-notes";
import { createSupabaseSecurityEventsDb, recordSecurityEvent, type SecurityEventKind } from "./amber-security-events";
import {
  checkRateLimit,
  createSupabaseUsageDb,
  rateLimitUserFrom,
  type RateLimitDecision,
  type RateLimitEndpoint,
  type UsageRecorder,
  warsawDay,
} from "./amber-rate-limit";
import { SECURITY_LOG_LIMIT, type EventRow, type UsageRow } from "./amber-security-dashboard";
import { createSupabaseServerClient } from "./supabase-auth/server";
import { isAdminEmail } from "./auth";
import { estimateCost } from "./amber-model-prices";
import {
  PANEL_DAYS,
  blockDecision,
  buildMetrics,
  buildUserRows,
  isBanned,
  isUuid,
  periodStart,
  type AuthUserRow,
  type ConversationRow,
  type EventRow as AdminEventRow,
  type PanelMetrics,
  type UsageRow as AdminUsageRow,
  type UserRow,
} from "./amber-admin-panel";

// Blokada „na stałe” (ok. 100 lat) – zdejmuje ją dopiero „Odblokuj”.
const BAN_DURATION = "876000h";

let cached: SupabaseClient | null = null;

// Klient z kluczem secret (omija RLS). Od lekcji 7 aplikacja NIE używa go do danych osób (rozmowy, profil, baza wiedzy).
// Lekcja 9 – świadomy wyjątek (AGENTS.md): tabela briefings. Briefing tworzy automat (cron, webhook), który nie ma
// zalogowanej osoby, a tabela ma RLS bez polityk – czyta i zapisuje ją wyłącznie serwer tym klientem.
// Rozmów, wiadomości i profili nadal NIE czytamy tym połączeniem.

export function getSupabase(): SupabaseClient | null {
  if (typeof window !== "undefined") throw new Error("lib/supabase.ts działa tylko na serwerze.");
  if (cached) return cached;
  const url = process.env.SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) return null;
  cached = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return cached;
}

// Lekcja 9: zapis porannego briefingu w tabeli briefings (klient z kluczem secret – patrz komentarz przy getSupabase).
export async function insertBriefing(row: {
  content: string;
  status: string;
  trigger_type: string;
  sources: unknown;
}): Promise<{ id: number; created_at: string }> {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Brak konfiguracji Supabase (SUPABASE_URL, SUPABASE_SECRET_KEY).");
  const { data, error } = await supabase.from("briefings").insert(row).select("id, created_at").single();
  if (error || !data) throw new Error(error?.message ?? "Brak odpowiedzi z bazy.");
  return { id: Number(data.id), created_at: String(data.created_at) };
}

// Lekcja 9 (W2 Standard): ostatni briefing z harmonogramu – żeby drugi „cron” tego samego dnia nie tworzył kolejnego.
// Tylko tabela briefings (klient z kluczem secret – patrz komentarz przy getSupabase).
export async function findLatestCronBriefing(): Promise<{ id: number; created_at: string; status: string } | null> {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Brak konfiguracji Supabase (SUPABASE_URL, SUPABASE_SECRET_KEY).");
  const { data, error } = await supabase
    .from("briefings")
    .select("id, created_at, status")
    .eq("trigger_type", "cron")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { id: Number(data.id), created_at: String(data.created_at), status: String(data.status) } : null;
}

// Lekcja 9 (W3): lista ostatnich wpisów z tabeli briefings dla strony /briefings (wspólne dla wszystkich zalogowanych).
// Wywoływać DOPIERO po sprawdzeniu zalogowanej osoby. Tylko tabela briefings (klucz secret – patrz getSupabase).
export type BriefingRow = { id: number; created_at: string; status: string; trigger_type: string; content: string };
export async function listBriefings(limit = 20): Promise<BriefingRow[]> {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Brak konfiguracji Supabase (SUPABASE_URL, SUPABASE_SECRET_KEY).");
  const { data, error } = await supabase
    .from("briefings")
    .select("id, created_at, status, trigger_type, content")
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 20));
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    id: Number(r.id), created_at: String(r.created_at), status: String(r.status), trigger_type: String(r.trigger_type), content: String(r.content),
  }));
}

// Lekcja 9 (W3 Dla szybkich): reakcje na webhook z numerem zdarzenia (event_id, unikalny indeks w bazie).
// Tylko tabela briefings (klient z kluczem secret – patrz getSupabase).
export async function findBriefingByEventId(eventId: string): Promise<{ id: number; created_at: string } | null> {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Brak konfiguracji Supabase (SUPABASE_URL, SUPABASE_SECRET_KEY).");
  const { data, error } = await supabase.from("briefings").select("id, created_at").eq("event_id", eventId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { id: Number(data.id), created_at: String(data.created_at) } : null;
}

// Zapis reakcji. Gdy baza odrzuci powtórzony event_id (kod 23505 – np. dwa zdarzenia naraz) → duplicate, bez drugiego wpisu.
export async function insertWebhookReaction(row: {
  content: string;
  status: string;
  trigger_type: string;
  sources: unknown;
  event_id: string;
}): Promise<{ duplicate: false; id: number; created_at: string } | { duplicate: true; id: number | null }> {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Brak konfiguracji Supabase (SUPABASE_URL, SUPABASE_SECRET_KEY).");
  const { data, error } = await supabase.from("briefings").insert(row).select("id, created_at").single();
  if (error?.code === "23505") {
    const existing = await findBriefingByEventId(row.event_id).catch(() => null);
    return { duplicate: true, id: existing?.id ?? null };
  }
  if (error || !data) throw new Error(error?.message ?? "Brak odpowiedzi z bazy.");
  return { duplicate: false, id: Number(data.id), created_at: String(data.created_at) };
}

// Lekcja 10, Warsztat 2: limit zapytań – licznik w tabeli api_usage. Świadomy wyjątek (AGENTS.md): tabela ma RLS
// bez polityk, więc czyta ją i zapisuje tylko serwer kluczem secret – i to dopiero PO sprawdzeniu zalogowanej osoby
// (funkcja dostaje jej sesję). Użytkownik nie może skasować ani zmienić własnego licznika.
export function rateLimitFor(endpoint: RateLimitEndpoint) {
  return async (session: unknown): Promise<RateLimitDecision> => {
    const client = getSupabase();
    const user = rateLimitUserFrom(session);
    const decision = await checkRateLimit(user, endpoint, {
      db: client ? createSupabaseUsageDb(client) : null,
      // Lekcja 11, Warsztat 2: blokada konta z /admin/users działa od razu (bez czekania na wygaśnięcie sesji).
      isBlocked: client ? (userId) => isUserBlocked(client, userId) : undefined,
    });
    // Lekcja 10, Warsztat 3: przekroczenie limitu → security_events (najwyżej raz na 10 min na osobę i rodzaj limitu).
    if (!decision.ok && decision.kind) {
      const kind = decision.kind === "konto zablokowane" ? "konto zablokowane" : decision.kind === "dzienny" ? "limit dzienny" : "limit godzinowy";
      await logSecurityEvent(session, kind, `${endpoint}`);
    }
    return decision;
  };
}

// Lekcja 10, Warsztat 3: zdarzenie bezpieczeństwa (security_events) – klucz secret, tylko serwer, PO sprawdzeniu sesji.
// session: wynik getApiSession() albo getCurrentUser(). Zapisujemy rodzaj i krótki powód – bez treści wiadomości.
export async function logSecurityEvent(session: unknown, kind: SecurityEventKind, reason: string): Promise<void> {
  const client = getSupabase();
  await recordSecurityEvent(client ? createSupabaseSecurityEventsDb(client) : null, rateLimitUserFrom(session), kind, reason);
}

// Lekcja 10, Warsztat 3: dane panelu /admin/security (security_events i api_usage – RLS bez polityk, klucz secret).
// Wywoływać WYŁĄCZNIE po sprawdzeniu, że zalogowana osoba jest administratorem (ADMIN_EMAILS) – app/admin/security/page.tsx.
export async function loadSecurityDashboard(now: Date = new Date()): Promise<{
  events: EventRow[];
  todayEvents: EventRow[];
  todayUsage: UsageRow[];
}> {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Brak konfiguracji Supabase (SUPABASE_URL, SUPABASE_SECRET_KEY).");
  const since = warsawDay(now).start.toISOString();
  const [events, todayEvents, todayUsage] = await Promise.all([
    supabase.from("security_events").select("id, created_at, user_email, kind, reason").order("created_at", { ascending: false }).limit(SECURITY_LOG_LIMIT),
    supabase.from("security_events").select("id, created_at, user_email, kind, reason").gte("created_at", since).in("kind", ["limit godzinowy", "limit dzienny"]).limit(1000),
    supabase.from("api_usage").select("user_email, input_tokens, output_tokens").gte("created_at", since).limit(10_000),
  ]);
  for (const r of [events, todayEvents, todayUsage]) if (r.error) throw new Error(r.error.message);
  return {
    events: (events.data ?? []) as EventRow[],
    todayEvents: (todayEvents.data ?? []) as EventRow[],
    todayUsage: (todayUsage.data ?? []) as UsageRow[],
  };
}

// ===== Lekcja 11, Warsztat 2: panel administratora (/admin/dashboard, /admin/users) =====
// Świadomy wyjątek 4 (AGENTS.md): klucz secret, wyłącznie PO sprawdzeniu ADMIN_EMAILS na serwerze (lib/admin-access.ts).
// Z conversations czytamy TYLKO user_id i created_at (liczby rozmów) – nigdy tytułów ani treści wiadomości.
const PANEL_ROW_LIMIT = 50_000;

// Czy konto jest zablokowane w Supabase Auth (banned_until w przyszłości). Błąd → wyjątek (limit odmówi – bez przepuszczania).
async function isUserBlocked(client: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await client.auth.admin.getUserById(userId);
  if (error) throw new Error(`blokada konta (odczyt): ${error.message}`);
  return isBanned(data.user?.banned_until ?? null, new Date());
}

// Wszystkie konta z Supabase Auth (strona po stronie).
async function listAllAuthUsers(client: SupabaseClient): Promise<AuthUserRow[]> {
  const all: AuthUserRow[] = [];
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`lista kont: ${error.message}`);
    const users = data.users ?? [];
    for (const u of users) {
      all.push({
        id: u.id,
        email: u.email ?? null,
        created_at: u.created_at,
        last_sign_in_at: u.last_sign_in_at ?? null,
        banned_until: u.banned_until ?? null,
      });
    }
    if (users.length < 1000) break;
  }
  return all;
}

function requireAdminClient(): SupabaseClient {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Brak konfiguracji Supabase (SUPABASE_URL, SUPABASE_SECRET_KEY).");
  return supabase;
}

export async function loadAdminDashboard(now: Date = new Date(), days = PANEL_DAYS): Promise<PanelMetrics> {
  const supabase = requireAdminClient();
  const since = periodStart(now, days).toISOString();
  const [usage, conversations, users] = await Promise.all([
    supabase.from("api_usage").select("created_at, user_id, model, input_tokens, output_tokens, endpoint").gte("created_at", since).limit(PANEL_ROW_LIMIT),
    supabase.from("conversations").select("created_at, user_id").gte("created_at", since).limit(PANEL_ROW_LIMIT),
    listAllAuthUsers(supabase),
  ]);
  for (const r of [usage, conversations]) if (r.error) throw new Error(r.error.message);
  return buildMetrics(
    { usage: (usage.data ?? []) as AdminUsageRow[], conversations: (conversations.data ?? []) as ConversationRow[], totalAccounts: users.length },
    now,
    estimateCost,
    days,
  );
}

export async function loadAdminUsers(now: Date = new Date()): Promise<UserRow[]> {
  const supabase = requireAdminClient();
  const since = periodStart(now).toISOString();
  const [users, conversations, usage, events] = await Promise.all([
    listAllAuthUsers(supabase),
    supabase.from("conversations").select("created_at, user_id").limit(PANEL_ROW_LIMIT),
    supabase.from("api_usage").select("created_at, user_id, model, input_tokens, output_tokens").gte("created_at", since).limit(PANEL_ROW_LIMIT),
    supabase.from("security_events").select("created_at, user_id, kind").gte("created_at", since).limit(PANEL_ROW_LIMIT),
  ]);
  for (const r of [conversations, usage, events]) if (r.error) throw new Error(r.error.message);
  return buildUserRows(
    {
      users,
      conversations: (conversations.data ?? []) as ConversationRow[],
      usage: (usage.data ?? []) as AdminUsageRow[],
      events: (events.data ?? []) as AdminEventRow[],
    },
    now,
    (email) => isAdminEmail(email),
  );
}

// Blokada / odblokowanie konta – blokada wbudowana w Supabase Auth (ban_duration), wyłącznie na serwerze.
// admin: zalogowany administrator (sprawdzony w akcji serwera). Identyfikator konta z przeglądarki sprawdzamy tutaj.
export async function setUserBlocked(
  admin: { id: string; email: string | null },
  targetId: unknown,
  block: boolean,
): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  if (!isUuid(targetId)) return { ok: false, message: "Nieprawidłowy identyfikator konta." };
  const supabase = requireAdminClient();
  const { data, error } = await supabase.auth.admin.getUserById(targetId);
  const target = !error && data.user ? { id: data.user.id, email: data.user.email ?? null } : null;
  const decision = blockDecision(admin, target, (email) => isAdminEmail(email));
  if (!decision.ok) return decision;
  const { error: updateError } = await supabase.auth.admin.updateUserById(targetId, { ban_duration: block ? BAN_DURATION : "none" });
  if (updateError) {
    console.error(`[Amber] /admin/users – błąd blokady: ${updateError.message.slice(0, 200)}`);
    return { ok: false, message: "Nie udało się zmienić stanu konta. Spróbuj ponownie." };
  }
  // Kto (user_id/user_email administratora), kogo (reason), kiedy (created_at).
  await logSecurityEvent(admin, block ? "blokada konta" : "odblokowanie konta", `konto ${target!.email ?? target!.id}`);
  return { ok: true, message: block ? `Zablokowano konto ${target!.email ?? ""}.` : `Odblokowano konto ${target!.email ?? ""}.` };
}

// Lekcja 7: magazyny danych osoby zalogowanej – z klienta jej sesji (RLS). Bez klucza secret.
// options.usage – Lekcja 10, Warsztat 3: tokeny embeddingów (dodawanie dokumentów) do rejestru api_usage.
export function createUserStores(userClient: SupabaseClient | null, options: { usage?: UsageRecorder } = {}): {
  conversations: ConversationStore | null;
  profile: ProfileStore | null;
  knowledge: KnowledgeStore | null;
  searchKnowledgeTool: ReturnType<typeof createSearchKnowledgeTool> | null;
  notes: NotesDb | null;
} {
  if (!userClient) return { conversations: null, profile: null, knowledge: null, searchKnowledgeTool: null, notes: null };
  const embed = getEmbedder(options.usage ? (u) => options.usage!.add(u) : undefined);
  return {
    conversations: createConversationStore(createSupabaseConversationDb(userClient)),
    profile: createProfileStore(createSupabaseProfileDb(userClient)),
    // Brak modelu embeddingów zgłasza sam zapis (komunikat po polsku).
    knowledge: createKnowledgeStore(createSupabaseKnowledgeDb(userClient), embed),
    // Narzędzie agenta searchKnowledge (null = brak modelu embeddingów).
    searchKnowledgeTool: embed ? createSearchKnowledgeTool({ embed, matchChunks: createSupabaseMatchChunks(userClient) }) : null,
    // Lekcja 10: notatki klienta w tabeli notes (RLS „tylko wlasne notatki”) – zamiast pamięci serwera.
    notes: createSupabaseNotesDb(userClient),
  };
}

// Zapis i odczyt rozmów zalogowanej osoby (lib/amber-conversations.ts). null = brak konfiguracji Supabase.
// Wywoływać dopiero PO sprawdzeniu sesji (endpointy i strony najpierw sprawdzają użytkownika).
export async function getUserConversationStore(): Promise<ConversationStore | null> {
  return createUserStores(await createSupabaseServerClient()).conversations;
}

// Lekcja 5 → 7: profil zalogowanej osoby (jeden wiersz na użytkownika, RLS). null = brak konfiguracji Supabase.
export async function getUserProfileStore(): Promise<ProfileStore | null> {
  return createUserStores(await createSupabaseServerClient()).profile;
}

// Lekcja 6 → 7: baza wiedzy zalogowanej osoby (dokumenty, fragmenty, embeddingi; RLS). null = brak konfiguracji.
export async function getUserKnowledgeStore(options: { usage?: UsageRecorder } = {}): Promise<KnowledgeStore | null> {
  return createUserStores(await createSupabaseServerClient(), options).knowledge;
}


