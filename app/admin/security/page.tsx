import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser, isAdminEmail } from "../../../lib/auth";
import { loginUrl } from "../../../lib/amber-auth-redirect";
import { loadSecurityDashboard, logSecurityEvent } from "../../../lib/supabase";
import { readDailyTokenLimit, warsawDay } from "../../../lib/amber-rate-limit";
import {
  SECURITY_LOG_LIMIT,
  buildAlerts,
  buildNearLimit,
  dayInfo,
  buildTopUsers,
  formatWarsaw,
  type EventRow,
  type UsageRow,
} from "../../../lib/amber-security-dashboard";

// Lekcja 10, Warsztat 3: panel bezpieczeństwa – logi, alerty i top użytkowników według tokenów zużytych dziś.
// Kolejność: 1) zalogowana osoba (bez niej /login), 2) e-mail z ADMIN_EMAILS – sprawdzany na serwerze, ZANIM odczytamy dane;
// pozostali widzą „Brak dostępu” (i zostaje ślad w security_events). Dane czyta serwer kluczem secret (wyjątek w AGENTS.md).
export const dynamic = "force-dynamic";

export default async function SecurityPage() {
  const user = await getCurrentUser();
  if (!user) redirect(loginUrl("/admin/security"));

  const back = (
    <div className="toolbar">
      <Link href="/" className="logout logout-text">
        ← Wróć do czatu
      </Link>
    </div>
  );

  if (!isAdminEmail(user.email)) {
    await logSecurityEvent(user, "brak dostępu", "panel /admin/security bez uprawnień administratora");
    return (
      <main className="chat history-page security-page">
        {back}
        <h1>Bezpieczeństwo</h1>
        <p className="error" role="alert">
          Brak dostępu. Panel bezpieczeństwa widzi tylko administrator.
        </p>
      </main>
    );
  }

  let events: EventRow[] = [];
  let todayEvents: EventRow[] = [];
  let todayUsage: UsageRow[] = [];
  let problem: string | null = null;
  try {
    ({ events, todayEvents, todayUsage } = await loadSecurityDashboard());
  } catch (error) {
    const details = error instanceof Error ? error.message : String(error);
    console.error(`[Amber] /admin/security – błąd bazy: ${details.slice(0, 300)}`);
    problem = "Nie udało się wczytać danych panelu. Odśwież stronę za chwilę.";
  }
  const alerts = buildAlerts(todayEvents);
  // Standard: alert 80% liczony ze WSZYSTKICH dzisiejszych wierszy (nie tylko z pierwszej dziesiątki).
  const dailyLimit = readDailyTokenLimit();
  const nearLimit = buildNearLimit(buildTopUsers(todayUsage, Number.MAX_SAFE_INTEGER), dailyLimit);
  const top = buildTopUsers(todayUsage);
  const day = warsawDay(new Date());
  const info = dayInfo(day.start, day.msToMidnight);

  return (
    <main className="chat history-page security-page">
      {back}
      <h1>Bezpieczeństwo</h1>
      <p className="briefings-note">Godziny w czasie polskim. Bez treści rozmów.</p>
      {/* Standard: od kiedy liczony jest bieżący dzień i kiedy limit dzienny się odnowi */}
      <p className="security-day">
        Bieżący dzień liczony od <strong>{info.start}</strong> czasu polskiego ({info.startLondon} w Londynie). Dzienny limit
        ({dailyLimit.toLocaleString("pl-PL")} tokenów na osobę) odnowi się za <strong>{info.left}</strong> – o północy czasu polskiego.
      </p>
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}

      <section className="security-section">
        <h2>Alerty – kto dziś przekroczył limit</h2>
        {/* Standard: konta, które zużyły co najmniej 80% dziennego limitu */}
        <h3 className="security-sub">80% dziennego limitu</h3>
        {nearLimit.length === 0 ? (
          <p className="hint">Nikt nie zużył dziś 80% dziennego limitu.</p>
        ) : (
          <table className="security-table">
            <thead>
              <tr><th>Konto</th><th>Tokeny dziś</th><th>Limitu</th></tr>
            </thead>
            <tbody>
              {nearLimit.map((n) => (
                <tr key={n.email}>
                  <td>{n.email}</td>
                  <td>{n.tokens.toLocaleString("pl-PL")}</td>
                  <td>{n.percent}%{n.percent >= 100 ? " – limit wyczerpany" : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <h3 className="security-sub">Przekroczone limity</h3>
        {alerts.length === 0 ? (
          <p className="hint">Dziś nikt nie przekroczył limitu.</p>
        ) : (
          <table className="security-table">
            <thead>
              <tr><th>Konto</th><th>Limit</th><th>Wpisy</th><th>Ostatnio</th></tr>
            </thead>
            <tbody>
              {alerts.map((a) => (
                <tr key={a.email}>
                  <td>{a.email}</td>
                  <td>{a.kinds.join(", ")}</td>
                  <td>{a.count}</td>
                  <td>{formatWarsaw(a.last)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="security-section">
        <h2>Top użytkowników – tokeny dziś</h2>
        {top.length === 0 ? (
          <p className="hint">Dziś nie było jeszcze wywołań modelu.</p>
        ) : (
          <table className="security-table">
            <thead>
              <tr><th>Konto</th><th>Tokeny razem</th><th>Wejście</th><th>Wyjście</th><th>Wywołania</th></tr>
            </thead>
            <tbody>
              {top.map((u) => (
                <tr key={u.email}>
                  <td>{u.email}</td>
                  <td>{u.tokens.toLocaleString("pl-PL")}</td>
                  <td>{u.input.toLocaleString("pl-PL")}</td>
                  <td>{u.output.toLocaleString("pl-PL")}</td>
                  <td>{u.calls}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="security-section">
        <h2>Logi – {SECURITY_LOG_LIMIT} ostatnich zdarzeń</h2>
        {events.length === 0 ? (
          <p className="hint">Brak zdarzeń.</p>
        ) : (
          <table className="security-table">
            <thead>
              <tr><th>Czas</th><th>Konto</th><th>Rodzaj</th><th>Powód</th></tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id}>
                  <td>{formatWarsaw(e.created_at)}</td>
                  <td>{e.user_email ?? "—"}</td>
                  <td>{e.kind}</td>
                  <td>{e.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
