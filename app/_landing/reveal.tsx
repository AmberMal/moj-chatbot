"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

// Lekcja 11, Warsztat 1: sekcja wchodzi płynnie przy przewijaniu (tylko przesunięcie i przezroczystość).
// Bez JavaScriptu i przy ograniczonych animacjach treść jest od razu widoczna (ukrywamy dopiero po uruchomieniu).
type Variant = "up" | "left" | "right" | "scale" | "fade";

export default function Reveal({
  children,
  className = "",
  variant = "up",
  delay = 0,
  as: Tag = "div",
}: {
  children: ReactNode;
  className?: string;
  variant?: Variant;
  delay?: number;
  as?: "div" | "li";
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [state, setState] = useState<"static" | "hidden" | "shown">("static");

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    // Element już widoczny na ekranie – zostaje bez animacji (bez mignięcia).
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight && rect.bottom > 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setState("shown");
          observer.disconnect();
        }
      },
      { rootMargin: "0px 0px -10% 0px" },
    );
    const start = window.setTimeout(() => {
      setState("hidden");
      observer.observe(el);
    }, 0);
    return () => {
      window.clearTimeout(start);
      observer.disconnect();
    };
  }, []);

  const style = { "--reveal-delay": `${delay}ms` } as CSSProperties;
  const cls = `${className} reveal reveal-${variant}${state === "hidden" ? " is-hidden" : ""}${state === "shown" ? " is-shown" : ""}`;
  return (
    <Tag ref={ref as never} className={cls} style={style}>
      {children}
    </Tag>
  );
}
