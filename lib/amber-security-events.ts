// Lekcja 10, Warsztat 3: zdarzenia bezpieczeństwa – ślad KAŻDEJ blokady w tabeli security_events.
// Tabela ma RLS bez polityk: zapis i odczyt tylko serwer kluczem secret (lib/supabase.ts → logSecurityEvent),
// i tylko PO sprawdzeniu zalogowanej osoby. Zapisujemy rodzaj i krótki powód – NIGDY treści rozmowy ani odrzuconej wiadomości.
// Przekroczenia limitów: najwyżej jeden wpis na 10 minut dla jednej osoby i jednego rodzaju limitu.
import type { SupabaseClient } from "@supabase/supabase-js";

export const SECURITY_EVENT_KINDS = [
  "odrzucone wejście",
  "odrzucony dokument",
  "zatrzymana odpowiedź",
  "limit godzinowy",
  "limit dzienny",
  "brak dostępu",
  // Lekcja 11, Warsztat 2: próba zablokowanego konta oraz blokady/odblokowania nadane w /admin/users (kto – user_email, kogo – reason, kiedy – created_at).
  "konto zablokowane",
  "blokada konta",
  "odblokowanie konta",
] as const;
export type SecurityEventKind = (typeof SECURITY_EVENT_KINDS)[number];
// Najwyżej jeden wpis na 10 minut na osobę i rodzaj (limity i próby zablokowanego konta – żeby nie zalać logu).
export const LIMIT_EVENT_KINDS: readonly SecurityEventKind[] = ["limit godzinowy", "limit dzienny", "konto zablokowane"];
export const LIMIT_EVENT_INTERVAL_MS = 10 * 60 * 1000;
export const MAX_REASON_CHARS = 200;

export type SecurityEventUser = { id: string; email: string };
export type SecurityEventRow = { user_id: string | null; user_email: string | null; kind: SecurityEventKind; reason: string };

export type SecurityEventsDb = {
  insert(row: SecurityEventRow): Promise<void>;
  // Czy ta osoba ma już wpis tego rodzaju od `since` (do ograniczenia wpisów o limitach).
  existsSince(userId: string, kind: SecurityEventKind, since: Date): Promise<boolean>;
};

export function createSupabaseSecurityEventsDb(client: SupabaseClient): SecurityEventsDb {
  return {
    async insert(row) {
      const { error } = await client.from("security_events").insert(row);
      if (error) throw new Error(`security_events (zapis)${error.code ? ` [${error.code}]` : ""}: ${error.message}`);
    },
    async existsSince(userId, kind, since) {
      const { count, error } = await client
        .from("security_events")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("kind", kind)
        .gte("created_at", since.toISOString());
      if (error) throw new Error(`security_events (odczyt)${error.code ? ` [${error.code}]` : ""}: ${error.message}`);
      return (count ?? 0) > 0;
    },
  };
}

// Zapis zdarzenia. Błąd zapisu nie zmienia odpowiedzi dla użytkownika (blokada i tak działa) – tylko wpis w logu.
// Zwraca, czy wiersz został zapisany (false: pominięty jako powtórka limitu albo błąd).
export async function recordSecurityEvent(
  db: SecurityEventsDb | null,
  user: SecurityEventUser | null,
  kind: SecurityEventKind,
  reason: string,
  now: Date = new Date(),
): Promise<boolean> {
  if (!db) {
    console.error(`[Amber] security_events: brak połączenia z bazą – nie zapisano „${kind}”.`);
    return false;
  }
  try {
    if (user && LIMIT_EVENT_KINDS.includes(kind)) {
      const recent = await db.existsSince(user.id, kind, new Date(now.getTime() - LIMIT_EVENT_INTERVAL_MS));
      if (recent) return false;
    }
    await db.insert({
      user_id: user?.id || null,
      user_email: user?.email || null,
      kind,
      reason: reason.replace(/\s+/g, " ").trim().slice(0, MAX_REASON_CHARS),
    });
    return true;
  } catch (error) {
    const details = error instanceof Error ? error.message : String(error);
    console.error(`[Amber] security_events: nie zapisano „${kind}”: ${details.slice(0, 200)}`);
    return false;
  }
}
