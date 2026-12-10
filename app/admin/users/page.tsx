import type { Metadata } from "next";
import AdminNav from "../admin-nav";
import { adminForPage } from "../admin-access";
import { loadAdminUsers } from "../../../lib/supabase";
import type { UserRow } from "../../../lib/amber-admin-panel";
import UsersTable from "./users-table";

// Lekcja 11, Warsztat 2: zarządzanie użytkownikami – lista kont, zużycie, zablokowane próby, blokada konta.
// Bez usuwania kont i bez podglądu cudzych rozmów. Dostęp: ADMIN_EMAILS, sprawdzane na serwerze przed odczytem danych.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Amber – panel: użytkownicy" };

export default async function AdminUsersPage() {
  const { admin } = await adminForPage("/admin/users");
  if (!admin) {
    return (
      <main className="admin-page">
        <AdminNav current="/admin/users" />
        <h1>Użytkownicy</h1>
        <p className="error" role="alert">Brak dostępu. Panel widzi tylko administrator.</p>
      </main>
    );
  }

  let rows: UserRow[] | null = null;
  try {
    rows = await loadAdminUsers();
  } catch (error) {
    console.error(`[Amber] /admin/users – błąd bazy: ${(error instanceof Error ? error.message : String(error)).slice(0, 300)}`);
  }

  return (
    <main className="admin-page">
      <AdminNav current="/admin/users" />
      <h1>Użytkownicy</h1>
      <p className="admin-note">
        Konta z Supabase Auth, rozmowy z <code>conversations</code>, tokeny z <code>api_usage</code>, próby z <code>security_events</code>.
        Blokada działa od razu i trafia do logu bezpieczeństwa. Administratorów z ADMIN_EMAILS nie da się zablokować.
      </p>
      {rows ? <UsersTable rows={rows} /> : <p className="error" role="alert">Nie udało się wczytać listy kont. Odśwież stronę za chwilę.</p>}
    </main>
  );
}
