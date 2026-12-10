"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { PRODUCT_NAME, PRODUCT_SLOGAN } from "../../lib/amber-product";

// Lekcja 11, Warsztat 1 (Standard): rolka 9:16, dokładnie 15 sekund, zatrzymuje się na ostatniej planszy.
// 0–3 s problem, 3–10 s trzy rzeczy, które potrafi Amber, 10–15 s nazwa, hasło i adres.
// Kliknięcie albo klawisz R – od początku (nowy „key” uruchamia animacje CSS jeszcze raz).

const PROBLEM = "Nie wiesz, ile kosztuje alarm i czy potrzebna jest wizyta?";
const FEATURES = [
  { title: "Oferta i ceny", text: "z dokumentów firmy, ze źródłem" },
  { title: "Pomoc przy usterce", text: "model, kod błędu, zdjęcie" },
  { title: "Notatki i profil", text: "pamięta Twoje sprawy" },
];

// Czas w sekundach jako zmienna CSS.
const at = (name: string, seconds: number) => ({ [name]: `${seconds}s` }) as CSSProperties;

export default function Reel({ siteUrl }: { siteUrl: string | null }) {
  const [run, setRun] = useState(0);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "r" || event.key === "R") setRun((n) => n + 1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <main className="rolka-page">
      <div
        key={run}
        className="rolka"
        role="button"
        tabIndex={0}
        aria-label={`Rolka ${PRODUCT_NAME}, 15 sekund. Kliknij albo naciśnij R, aby odtworzyć od początku.`}
        onClick={() => setRun((n) => n + 1)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setRun((n) => n + 1);
          }
        }}
      >
        {/* 0–3 s: problem */}
        <section className="rolka-slide" style={{ ...at("--in", 0.1), ...at("--out", 2.6) }}>
          <p className="rolka-small">Znasz to?</p>
          <p className="rolka-big">{PROBLEM}</p>
          <span className="rolka-line" />
        </section>

        {/* 3–10 s: trzy rzeczy, jedna po drugiej */}
        <section className="rolka-slide" style={{ ...at("--in", 3.1), ...at("--out", 9.6) }}>
          <p className="rolka-small">{PRODUCT_NAME} potrafi</p>
          <ol className="rolka-list">
            {FEATURES.map((f, i) => (
              <li key={f.title} className="rolka-item" style={at("--in", 3.6 + i * 2)}>
                <span className="rolka-num">{i + 1}</span>
                <span>
                  <strong>{f.title}</strong>
                  <em>{f.text}</em>
                </span>
              </li>
            ))}
          </ol>
        </section>

        {/* 10–15 s: nazwa, hasło i adres – zostaje na ekranie */}
        <section className="rolka-slide rolka-final" style={at("--in", 10.1)}>
          <span className="brand-logo rolka-logo">{PRODUCT_NAME}</span>
          <p className="rolka-big">{PRODUCT_SLOGAN}</p>
          <span className="rolka-line" />
          {siteUrl && <p className="rolka-url">{siteUrl}</p>}
        </section>

        <span className="rolka-progress" aria-hidden="true" />
      </div>
    </main>
  );
}
