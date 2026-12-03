import { getApiSession, isAdminEmail } from "../../../lib/auth";
import { rateLimitUserFrom, type UsageRecorder } from "../../../lib/amber-rate-limit";
import { findDocumentInjection } from "../../../lib/amber-blocked-phrases";
import { createUploadApi } from "../../../lib/amber-knowledge";
import { getUserKnowledgeStore, logSecurityEvent, rateLimitFor } from "../../../lib/supabase";

// Lekcja 6, Warsztat 2: baza wiedzy – GET lista dokumentów, POST import z postępem (fragmenty + embeddingi),
// DELETE usunięcie dokumentu. Zawsze najpierw sesja (bez niej 401), dopiero potem baza i model.
// Klucze Supabase i OpenRouter zostają na serwerze.
export const dynamic = "force-dynamic";

// Lekcja 10, Warsztat 3: API tworzone dla KAŻDEGO zapytania – rejestr tokenów (wiersz api_usage) należy do jednego
// zapytania i jednej osoby, więc nie może być wspólny dla całego serwera.
function createApi() {
  let usage: UsageRecorder | undefined;
  return createUploadApi({
    // Zalogowana osoba (zweryfikowana sesja Supabase) – bez niej 401, zanim dotkniemy bazy.
    getSession: () => getApiSession(),
    // Lekcja 7: baza wiedzy zalogowanej osoby (klient jej sesji, RLS). Lekcja 10: tokeny embeddingów do api_usage.
    getStore: () => getUserKnowledgeStore({ usage }),
    // Lekcja 10: wspólny limit zapytań – dodawanie dokumentów (embeddingi).
    rateLimit: async (session) => {
      const limit = await rateLimitFor("baza-wiedzy")(session);
      if (limit.ok) usage = limit.usage;
      return limit;
    },
    // Lekcja 10: tylko administrator (ADMIN_EMAILS) – e-mail ze sprawdzonej sesji, nie z formularza.
    isAdmin: (session) => isAdminEmail(rateLimitUserFrom(session)?.email),
    // Lekcja 10: dokument z poleceniem dla asystenta AI nie jest zapisywany (lista: lib/amber-blocked-phrases.ts).
    findInjection: findDocumentInjection,
    // Lekcja 10, Warsztat 3: blokady do security_events.
    onSecurityEvent: (session, kind, reason) => logSecurityEvent(session, kind, reason),
  });
}

export async function GET(req: Request) {
  return createApi().GET(req);
}
export async function POST(req: Request) {
  return createApi().POST(req);
}
export async function DELETE(req: Request) {
  return createApi().DELETE(req);
}
