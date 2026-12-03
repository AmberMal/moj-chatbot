import { getApiSession, isAdminEmail } from "../../../lib/auth";
import { rateLimitUserFrom } from "../../../lib/amber-rate-limit";
import { findDocumentInjection } from "../../../lib/amber-blocked-phrases";
import { createUploadApi } from "../../../lib/amber-knowledge";
import { getUserKnowledgeStore, rateLimitFor } from "../../../lib/supabase";

// Lekcja 6, Warsztat 2: baza wiedzy – GET lista dokumentów, POST import z postępem (fragmenty + embeddingi),
// DELETE usunięcie dokumentu. Zawsze najpierw sesja (bez niej 401), dopiero potem baza i model.
// Klucze Supabase i OpenRouter zostają na serwerze.
export const dynamic = "force-dynamic";

const api = createUploadApi({
  // Zalogowana osoba (zweryfikowana sesja Supabase) – bez niej 401, zanim dotkniemy bazy.
  getSession: () => getApiSession(),
  // Lekcja 7: baza wiedzy zalogowanej osoby (klient jej sesji, RLS).
  getStore: getUserKnowledgeStore,
  // Lekcja 10: wspólny limit zapytań – dodawanie dokumentów (embeddingi).
  rateLimit: rateLimitFor("baza-wiedzy"),
  // Lekcja 10: tylko administrator (ADMIN_EMAILS) – e-mail ze sprawdzonej sesji, nie z formularza.
  isAdmin: (session) => isAdminEmail(rateLimitUserFrom(session)?.email),
  // Lekcja 10: dokument z poleceniem dla asystenta AI nie jest zapisywany (lista: lib/amber-blocked-phrases.ts).
  findInjection: findDocumentInjection,
});

export async function GET(req: Request) {
  return api.GET(req);
}
export async function POST(req: Request) {
  return api.POST(req);
}
export async function DELETE(req: Request) {
  return api.DELETE(req);
}
