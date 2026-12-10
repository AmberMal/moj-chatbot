"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

// Lekcja 11, Warsztat 3: przełącznik motywu jasny / ciemny – na każdej stronie (app/layout.tsx).
// Wybór w localStorage („amber-motyw”); motyw ustawia skrypt w <head> PRZED pokazaniem strony, więc nic nie miga.
export const THEME_KEY = "amber-motyw";
type Theme = "light" | "dark";

function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    const id = window.setTimeout(() => setTheme(currentTheme()), 0);
    return () => window.clearTimeout(id);
  }, []);

  function toggle() {
    const next: Theme = currentTheme() === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // bez pamięci przeglądarki motyw działa do odświeżenia
    }
    setTheme(next);
  }

  // Rolka (/rolka) do nagrywania – bez przycisku na obrazie.
  if (pathname === "/rolka") return null;
  const dark = theme === "dark";
  return (
    <button type="button" className="theme-toggle" onClick={toggle} aria-label={dark ? "Włącz jasny motyw" : "Włącz ciemny motyw"} title={dark ? "Jasny motyw" : "Ciemny motyw"}>
      <span aria-hidden="true">{dark ? "☀︎" : "☾"}</span>
    </button>
  );
}
