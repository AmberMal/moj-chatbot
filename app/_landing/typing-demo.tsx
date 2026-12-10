"use client";

import { useEffect, useState } from "react";

// Lekcja 11, Warsztat 1: główna animacja strony powitalnej – krótka rozmowa, która „pisze się” na oczach.
// To zwykły tekst na stronie (podpis „Przykład”), bez wywołania modelu.
// Pełny tekst jest od początku na stronie (dla czytników ekranu i bez JavaScriptu) – animowana warstwa leży na nim.
// Przy ograniczonych animacjach w systemie od razu cały tekst.

const QUESTION_SPEED = 38; // ms na znak
const ANSWER_SPEED = 18;
const PAUSE_BEFORE_ANSWER = 700;

export default function TypingDemo({ question, answer }: { question: string; answer: string }) {
  // -1 = jeszcze bez animacji (render serwera): cały tekst widoczny.
  const [q, setQ] = useState(-1);
  const [a, setA] = useState(-1);
  const [thinking, setThinking] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timers: number[] = [];
    let t = 500;
    // Ustawienia zaczynamy od pustego tekstu w osobnym zadaniu (nie bezpośrednio w efekcie).
    timers.push(window.setTimeout(() => {
      setQ(0);
      setA(0);
    }, 0));
    for (let i = 1; i <= question.length; i++) {
      t += QUESTION_SPEED;
      timers.push(window.setTimeout(() => setQ(i), t));
    }
    t += 150;
    timers.push(window.setTimeout(() => setThinking(true), t));
    t += PAUSE_BEFORE_ANSWER;
    timers.push(window.setTimeout(() => setThinking(false), t));
    for (let i = 1; i <= answer.length; i++) {
      t += ANSWER_SPEED;
      timers.push(window.setTimeout(() => setA(i), t));
    }
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [question, answer]);

  const qText = q < 0 ? question : question.slice(0, q);
  const aText = a < 0 ? answer : answer.slice(0, a);
  const typingQ = q >= 0 && q < question.length;
  const showAnswer = a !== 0 || thinking;

  return (
    <figure className="demo" aria-label={`Przykład rozmowy. Pytanie: ${question} Odpowiedź: ${answer}`}>
      <figcaption className="demo-label">Przykład</figcaption>
      <div className="demo-window" aria-hidden="true">
        <div className="demo-bar">
          <span />
          <span />
          <span />
        </div>
        <div className="demo-body">
          <p className="demo-msg demo-user">
            <span className="demo-sizer">{question}</span>
            <span className="demo-typed">
              {qText}
              {typingQ && <span className="demo-caret" />}
            </span>
          </p>
          <p className={`demo-msg demo-bot${showAnswer ? " is-shown" : ""}`}>
            <span className="demo-sizer">{answer}</span>
            <span className="demo-typed">
              {thinking && a === 0 ? <span className="demo-dots"><i /><i /><i /></span> : aText}
            </span>
          </p>
        </div>
      </div>
    </figure>
  );
}
