import Link from "next/link";
import { adminForPage } from "../admin/admin-access";
import { formatBriefingTime } from "../../lib/amber-briefing";
import { briefingPreview, contentLines } from "../../lib/amber-briefing-view";
import { listBriefings, type BriefingRow } from "../../lib/supabase";

// Lekcja 9, Warsztat 3: wszystko, co agent zrobił sam (briefingi z harmonogramu, ręczne, reakcje na webhook).
// 17.12 (poprawka bezpieczeństwa): wpisy mogą zawierać dane klientów (np. skargi z webhooka), a rejestracja jest
// otwarta (lekcja 11) – dlatego TYLKO administrator. Najpierw zalogowana osoba (bez niej – strona logowania), potem
// ADMIN_EMAILS na serwerze (adminForPage, jak panel /admin); dopiero wtedy serwer czyta tabelę briefings kluczem secret
// (wyjątek opisany w AGENTS.md). Inne konto: „Brak dostępu” + ślad w security_events.
// Karta: nagłówek + krótki podgląd; kliknięcie w kartę rozwija pełną treść (<details>, bez JavaScriptu).
export const dynamic = "force-dynamic";

const TRIGGER_LABELS: Record<string, string> = { cron: "⏰ harmonogram", "ręcznie": "✋ ręcznie", webhook: "🔔 webhook" };
const statusClass = (s: string) => (s === "ok" ? "ok" : s === "błąd" ? "error" : "partial");

export default async function BriefingsPage() {
  const { admin } = await adminForPage("/briefings");
  if (!admin) {
    return (
      <main className="chat history-page briefings-page">
        <div className="toolbar">
          <Link href="/" className="logout logout-text">
            ← Wróć do czatu
          </Link>
        </div>
        <h1>Briefingi</h1>
        <p className="error" role="alert">Brak dostępu. Briefingi widzi tylko administrator.</p>
      </main>
    );
  }

  let rows: BriefingRow[] = [];
  let problem: string | null = null;
  try {
    rows = await listBriefings(20);
  } catch (error) {
    const details = error instanceof Error ? error.message : String(error);
    console.error(`[Amber] /briefings – błąd bazy: ${details.slice(0, 300)}`);
    problem = "Nie udało się wczytać briefingów. Odśwież stronę za chwilę.";
  }

  return (
    <main className="chat history-page briefings-page">
      <div className="toolbar">
        <Link href="/" className="logout logout-text">
          ← Wróć do czatu
        </Link>
      </div>
      <h1>Briefingi</h1>
      <p className="briefings-note">Wszystko, co agent zrobił sam – 20 ostatnich wpisów. Widoczne tylko dla administratora.</p>
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      {!problem && rows.length === 0 && <p className="hint">Nie ma jeszcze żadnych briefingów.</p>}
      {!problem && rows.length > 0 && (
        <ul className="briefing-list">
          {rows.map((r) => (
            <li key={r.id} className="briefing-card">
              {/* Standard W3: kliknięcie w kartę (nagłówek albo podgląd) rozwija pełną treść – <details>, bez JavaScriptu */}
              <details className="briefing-details">
                <summary>
                  <span className="briefing-meta">
                    <time dateTime={r.created_at}>{formatBriefingTime(r.created_at)}</time>
                    <span className="briefing-badge">{TRIGGER_LABELS[r.trigger_type] ?? r.trigger_type}</span>
                    <span className={`briefing-badge briefing-status-${statusClass(r.status)}`}>{r.status}</span>
                  </span>
                  <span className="briefing-preview">{briefingPreview(r.content)}</span>
                  <span className="briefing-toggle" aria-hidden="true" />
                </summary>
                <div className="briefing-content">
                  {contentLines(r.content).map((line, i) =>
                    line.kind === "gap" ? (
                      <div key={i} className="briefing-gap" />
                    ) : line.kind === "link" ? (
                      <div key={i} className="briefing-link">
                        <a href={line.url} target="_blank" rel="noopener noreferrer">
                          otwórz artykuł ↗
                        </a>
                      </div>
                    ) : (
                      <div key={i}>{line.text}</div>
                    ),
                  )}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
