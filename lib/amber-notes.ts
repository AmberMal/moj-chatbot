// Lekcja 10, Warsztat 1 (naprawa): notatki klienta w tabeli notes w Supabase – zamiast pamięci serwera.
// Połączenie ZALOGOWANEJ osoby (to samo co dla profilu, lib/supabase.ts → createUserStores). Nigdy kluczem secret.
// Kto jest właścicielem, decyduje sesja sprawdzona na serwerze: kolumnę user_id wpisuje sama baza (default auth.uid()),
// a RLS („tylko wlasne notatki”) pokazuje tylko wiersze tej osoby. Model podaje wyłącznie akcję i treść.
import type { SupabaseClient } from "@supabase/supabase-js";

export type NoteRow = { id: number; created_at: string; content: string };

export type NotesDb = {
  // Notatki zalogowanej osoby, od najstarszej (najwyżej `limit`).
  list(limit: number): Promise<NoteRow[]>;
  // Liczba notatek zalogowanej osoby.
  count(): Promise<number>;
  // Nowa notatka zalogowanej osoby (bez user_id – wpisuje go baza).
  insert(content: string): Promise<NoteRow>;
};

function toRow(data: unknown): NoteRow {
  const row = data as { id: unknown; created_at: unknown; content: unknown };
  return { id: Number(row.id), created_at: String(row.created_at), content: String(row.content) };
}

function dbError(action: string, error: { message?: string; code?: string } | null): Error {
  return new Error(`Supabase (${action})${error?.code ? ` [${error.code}]` : ""}: ${error?.message ?? "brak odpowiedzi"}`);
}

export function createSupabaseNotesDb(client: SupabaseClient): NotesDb {
  return {
    async list(limit) {
      const { data, error } = await client
        .from("notes")
        .select("id, created_at, content")
        .order("id", { ascending: true })
        .limit(limit);
      if (error) throw dbError("odczyt notatek", error);
      return (data ?? []).map(toRow);
    },
    async count() {
      const { count, error } = await client.from("notes").select("id", { count: "exact", head: true });
      if (error) throw dbError("liczenie notatek", error);
      return count ?? 0;
    },
    async insert(content) {
      const { data, error } = await client.from("notes").insert({ content }).select("id, created_at, content").single();
      if (error || !data) throw dbError("zapis notatki", error);
      return toRow(data);
    },
  };
}
