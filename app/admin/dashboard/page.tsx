import type { Metadata } from "next";
import AdminNav from "../admin-nav";
import { adminForPage } from "../admin-access";
import { loadAdminDashboard } from "../../../lib/supabase";
import { PANEL_DAYS, formatCost, formatNumber, type PanelMetrics } from "../../../lib/amber-admin-panel";
import { MODEL_PRICES_CHECKED } from "../../../lib/amber-model-prices";
import Charts from "./charts";

// Lekcja 11, Warsztat 2: dashboard użycia – cztery metryki z ostatnich 7 dni i wykresy dzień po dniu.
// Dostęp: zalogowana osoba z ADMIN_EMAILS (sprawdzane na serwerze, zanim cokolwiek przeczytamy). Dane liczy serwer.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Amber – panel: dashboard" };

export default async function AdminDashboardPage() {
  const { admin } = await adminForPage("/admin/dashboard");
  if (!admin) {
    return (
      <main className="admin-page">
        <AdminNav current="/admin/dashboard" />
        <h1>Dashboard</h1>
        <p className="error" role="alert">Brak dostępu. Panel widzi tylko administrator.</p>
      </main>
    );
  }

  let metrics: PanelMetrics | null = null;
  try {
    metrics = await loadAdminDashboard();
  } catch (error) {
    console.error(`[Amber] /admin/dashboard – błąd bazy: ${(error instanceof Error ? error.message : String(error)).slice(0, 300)}`);
  }

  const period = `ostatnie ${PANEL_DAYS} dni, z dziś (czas polski)`;
  return (
    <main className="admin-page">
      <AdminNav current="/admin/dashboard" />
      <h1>Dashboard</h1>
      {!metrics ? (
        <p className="error" role="alert">Nie udało się wczytać danych panelu. Odśwież stronę za chwilę.</p>
      ) : (
        <>
          <div className="admin-tiles">
            <section className="admin-tile">
              <h2>Użytkownicy</h2>
              <p className="admin-value">{formatNumber(metrics.activeUsers)}</p>
              <p className="admin-source">
                Aktywne konta (co najmniej jedno zapytanie) – tabela <code>api_usage</code>, {period}.
                {metrics.totalAccounts !== null && <> Wszystkich kont: {formatNumber(metrics.totalAccounts)} (Supabase Auth).</>}
              </p>
            </section>
            <section className="admin-tile">
              <h2>Rozmowy</h2>
              <p className="admin-value">{formatNumber(metrics.conversations)}</p>
              <p className="admin-source">Nowe rozmowy – tabela <code>conversations</code> (kolumna created_at), {period}.</p>
            </section>
            <section className="admin-tile">
              <h2>Tokeny</h2>
              <p className="admin-value">{formatNumber(metrics.tokens)}</p>
              <p className="admin-source">
                Wejściowe + wyjściowe – tabela <code>api_usage</code>, {period}. Wywołań: {formatNumber(metrics.calls)}.
              </p>
            </section>
            <section className="admin-tile">
              <h2>Koszt</h2>
              <p className="admin-value">{formatCost(metrics.cost)}</p>
              <p className="admin-source">
                <strong>Szacunek</strong> z tokenów (<code>api_usage</code>) i cen modeli z <code>lib/amber-model-prices.ts</code> (ceny
                OpenRouter z {MODEL_PRICES_CHECKED}), {period}.
                {metrics.unknownCostCalls > 0 && <> Bez ceny (np. obrazy): {formatNumber(metrics.unknownCostCalls)} wywołań – nie są w sumie.</>}
              </p>
            </section>
          </div>
          <Charts series={metrics.series} />
          <p className="admin-note">Dni bez danych są na wykresach jako zero. Bez treści rozmów – tylko liczby.</p>
        </>
      )}
    </main>
  );
}
