import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser, isAdminEmail } from "../lib/auth";
import { loginUrl } from "../lib/amber-auth-redirect";
import Chat from "./chat";
import Landing from "./_landing/landing";

// Komponent serwerowy: sesję sprawdzamy na serwerze, zanim pokażemy czat. Czyta ciasteczka – zawsze dynamiczny.
export const dynamic = "force-dynamic";

// Lekcja 11, Warsztat 1: tytuł i opis strony (karta przeglądarki, wyszukiwarki).
export const metadata: Metadata = {
  title: "Amber – odpowiedzi o alarmy, CCTV i ochronę przeciwpożarową",
  description:
    "Asystent Amber Security Systems Ltd. Zapytaj o alarm, CCTV, kontrolę dostępu albo system przeciwpożarowy i dowiedz się, jaki jest następny krok.",
};

export default async function Home({ searchParams }: { searchParams: Promise<{ c?: string | string[] }> }) {
  // Lekcja 7: zalogowana osoba (zweryfikowana sesja Supabase).
  const user = await getCurrentUser();
  if (!user) {
    // Link do konkretnej rozmowy (/?c=…) – jak dotąd logowanie i powrót do tej rozmowy.
    const { c } = await searchParams;
    if (c !== undefined) redirect(loginUrl(`/?c=${Array.isArray(c) ? c[0] : c}`));
    // Lekcja 11, Warsztat 1: niezalogowana osoba widzi stronę powitalną (bez modelu i bez bazy).
    return <Landing />;
  }

  return (
    <main className="chat">
      <header className="brand">
        <h1 className="brand-logo">Amber</h1>
        <p className="brand-tagline">Asystent Amber Security Systems Ltd – alarmy, CCTV i ochrona przeciwpożarowa</p>
      </header>
      <Chat email={user.email} name={user.name} avatarUrl={user.avatarUrl} isAdmin={isAdminEmail(user.email)} />
    </main>
  );
}
