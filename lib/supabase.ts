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
    const decision = await checkRateLimit(user, endpoint, { db: client ? createSupabaseUsageDb(client) : null });
    // Lekcja 10, Warsztat 3: przekroczenie limitu → security_events (najwyżej raz na 10 min na osobę i rodzaj limitu).
    if (!decision.ok && decision.kind) {
      await logSecurityEvent(session, decision.kind === "dzienny" ? "limit dzienny" : "limit godzinowy", `${endpoint}`);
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


