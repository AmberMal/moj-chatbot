"use client";

import { useMemo, useState, useTransition } from "react";
import type { UserRow } from "../../../lib/amber-admin-panel";
import { changeUserBlock } from "./actions";

// Lekcja 11, Warsztat 2: tabela kont – sortowanie po zużyciu, wyszukiwanie po e-mailu, „Zablokuj / Odblokuj” z potwierdzeniem.
type SortKey = "tokens7d" | "tokensToday" | "conversations" | "blockedAttempts" | "createdAt";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "tokens7d", label: "Tokeny (7 dni)" },
  { key: "tokensToday", label: "Tokeny (dziś)" },
  { key: "conversations", label: "Rozmowy" },
  { key: "blockedAttempts", label: "Zablokowane próby" },
  { key: "createdAt", label: "Data założenia" },
];

const date = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", dateStyle: "short", timeStyle: "short" }).format(new Date(iso)) : "—";
const num = (v: number) => v.toLocaleString("pl-PL");

export default function UsersTable({ rows }: { rows: UserRow[] }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("tokens7d");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? rows.filter((r) => r.email.toLowerCase().includes(q)) : [...rows];
    return list.sort((a, b) =>
      sort === "createdAt" ? b.createdAt.localeCompare(a.createdAt) : (b[sort] as number) - (a[sort] as number),
    );
  }, [rows, query, sort]);

  function toggle(row: UserRow) {
    const block = !row.blocked;
    const question = block
      ? `Zablokować konto ${row.email}? Ta osoba od razu straci dostęp do Amber.`
      : `Odblokować konto ${row.email}?`;
    if (!window.confirm(question)) return;
    setMessage(null);
    startTransition(async () => {
      const result = await changeUserBlock(row.id, block);
      setMessage({ ok: result.ok, text: result.message });
    });
  }

  return (
    <>
      <div className="admin-filters">
        <label>
          Szukaj po e-mailu
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="np. jan@" />
        </label>
        <label>
          Sortuj według
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {message && (
        <p className={message.ok ? "admin-ok" : "error"} role={message.ok ? "status" : "alert"}>
          {message.text}
        </p>
      )}
      {visible.length === 0 ? (
        <p className="hint">{rows.length === 0 ? "Nie ma jeszcze żadnych kont." : "Brak kont pasujących do wyszukiwania."}</p>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>E-mail</th>
                <th>Stan</th>
                <th>Akcja</th>
                <th>Założone</th>
                <th>Ostatnie logowanie</th>
                <th>Rozmowy</th>
                <th>Tokeny 7 dni</th>
                <th>Tokeny dziś</th>
                <th>Zablokowane próby (7 dni)</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.id}>
                  <td>{r.email}</td>
                  <td>
                    <span className={r.blocked ? "admin-state admin-state-off" : "admin-state"}>{r.blocked ? "zablokowane" : "aktywne"}</span>
                  </td>
                  <td>
                    {r.protected ? (
                      <span className="admin-muted">administrator</span>
                    ) : (
                      <button type="button" className={r.blocked ? "admin-btn" : "admin-btn admin-btn-danger"} disabled={pending} onClick={() => toggle(r)}>
                        {r.blocked ? "Odblokuj" : "Zablokuj"}
                      </button>
                    )}
                  </td>
                  <td>{date(r.createdAt)}</td>
                  <td>{date(r.lastSignInAt)}</td>
                  <td>{num(r.conversations)}</td>
                  <td>{num(r.tokens7d)}</td>
                  <td>{num(r.tokensToday)}</td>
                  <td>{num(r.blockedAttempts)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
