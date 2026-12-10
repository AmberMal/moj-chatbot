import type { Metadata } from "next";
import Link from "next/link";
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

// Standard: okres 7 albo 30 dni (?okres=30). Inna wartość → 7.
const PERIODS = [7, 30] as const;

export default async function AdminDashboardPage({ searchParams }: { searchParams: Promise<{ okres?: string | string[] }> }) {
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

  const raw = (await searchParams).okres;
  const days = PERIODS.find((p) => String(p) === (Array.isArray(raw) ? raw[0] : raw)) ?? PANEL_DAYS;

  let metrics: PanelMetrics | null = null;
  try {
    metrics = await loadAdminDashboard(new Date(), days);
  } catch (error) {
    console.error(`[Amber] /admin/dashboard – błąd bazy: ${(error instanceof Error ? error.message : String(error)).slice(0, 300)}`);
  }

  const period = `ostatnie ${days} dni, z dziś (czas polski)`;
  return (
    <main className="admin-page">
      <AdminNav current="/admin/dashboard" />
      <h1>Dashboard</h1>
      {/* Standard: przełącznik okresu – kafelki i wykresy zmieniają się razem */}
      <nav className="admin-period" aria-label="Okres">
        {PERIODS.map((p) => (
          <Link key={p} href={p === PANEL_DAYS ? "/admin/dashboard" : `/admin/dashboard?okres=${p}`} className="admin-tab" aria-current={p === days ? "page" : undefined}>
            {p} dni
          </Link>
        ))}
      </nav>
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
              <p className="admin-split">
                <span>wejściowe: {formatNumber(metrics.inputTokens)}</span>
                <span>wyjściowe: {formatNumber(metrics.outputTokens)}</span>
              </p>
              <p className="admin-source">
                Kolumny input_tokens i output_tokens – tabela <code>api_usage</code>, {period}. Wywołań: {formatNumber(metrics.calls)}.
              </p>
            </section>
            <section className="admin-tile">
              <h2>Koszt</h2>
              <p className="admin-value">{formatCost(metrics.cost)}</p>
              <p className="admin-source">
                <strong>Szacunek</strong> z tokenów (<code>api_usage</code>) i cen modeli z <code>lib/amber-model-prices.ts</code> (ceny
                OpenRouter z {MODEL_PRICES_CHECKED}), {period}.
                {metrics.unknownCostCalls > 0 && (
                  <strong className="admin-warn"> Koszt nieznany dla {formatNumber(metrics.unknownCostCalls)} z {formatNumber(metrics.calls)} wywołań (model bez ceny, np. obrazy) – nie są w sumie.</strong>
                )}
              </p>
            </section>
          </div>
          <Charts series={metrics.series} />
          {/* W2 Dla szybkich: liczby ważne dla mojego produktu (cztery główne metryki bez zmian) */}
          <h2 className="admin-subtitle">Czy Amber się przydaje?</h2>
          <div className="admin-extra">
            <section className="admin-tile">
              <h2>Koszt jednej rozmowy</h2>
              <p className="admin-value">{formatCost(metrics.costPerConversation)}</p>
              <p className="admin-source">
                <strong>Szacunek:</strong> koszt (kafelek „Koszt”) ÷ liczba nowych rozmów (<code>conversations</code>), {period}. Bez rozmów albo bez
                znanego kosztu: „brak danych”.
              </p>
            </section>
            <section className="admin-tile admin-usage">
              <h2>Z czego klienci korzystają najczęściej</h2>
              {metrics.endpoints.length === 0 ? (
                <p className="hint">Brak wywołań w tym okresie.</p>
              ) : (
                <ol className="admin-bars">
                  {metrics.endpoints.map((e) => (
                    <li key={e.endpoint}>
                      <span className="admin-bar-label">{e.label}</span>
                      <span className="admin-bar-track" aria-hidden="true">
                        <span className="admin-bar-fill" style={{ width: `${Math.max(4, (e.count / metrics.endpoints[0].count) * 100)}%` }} />
                      </span>
                      <span className="admin-bar-count">{formatNumber(e.count)}</span>
                    </li>
                  ))}
                </ol>
              )}
              <p className="admin-source">Liczba wywołań według funkcji – kolumna endpoint w tabeli <code>api_usage</code>, {period}.</p>
            </section>
          </div>
          <p className="admin-note">Dni bez danych są na wykresach jako zero. Bez treści rozmów – tylko liczby.</p>
        </>
      )}
    </main>
  );
}
