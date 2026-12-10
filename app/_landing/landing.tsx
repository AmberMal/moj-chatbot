import Link from "next/link";
import { EXAMPLE_ANSWER, EXAMPLE_QUESTION, LOGIN_PAGE_PATH, PRODUCT_COMPANY, PRODUCT_NAME, SIGNUP_PATH } from "../../lib/amber-product";
import TypingDemo from "./typing-demo";
import Reveal from "./reveal";

// Lekcja 11, Warsztat 1: strona powitalna dla osób bez konta (opis produktu: PRODUKT.md).
// Komponent serwerowy bez modelu i bez bazy – tylko tekst i dwa małe komponenty klienckie (animacje).
// Wszystkie zdania o możliwościach opisują funkcje, które naprawdę są w aplikacji.

const FEATURES = [
  {
    title: "Oferta i ceny",
    text: "Odpowiada z dokumentów firmy i podaje źródło.",
  },
  {
    title: "Pomoc przy usterce",
    text: "Dopytuje o model i kod błędu. Możesz dodać zdjęcie.",
  },
  {
    title: "Notatki i profil",
    text: "Pamięta Twój profil i na prośbę zapisuje notatki.",
  },
];

const STEPS = [
  { title: "Załóż konto", text: "E-mail i hasło albo konto Google." },
  { title: "Kliknij przykład", text: "Gotowe pytanie czeka w czacie." },
  { title: "Zadaj własne pytanie", text: "Zwykłymi słowami." },
];

const SITUATIONS = [
  "Starszy alarm w domu – czy da się go serwisować?",
  "Firma – serwis systemu przeciwpożarowego.",
  "Kamery z podglądem w telefonie.",
];

const FAQ = [
  {
    q: "Co dzieje się z moimi danymi?",
    a: "Widzisz je tylko Ty. Wiadomości trafiają do modelu AI, który pisze odpowiedź. Rozmowę usuniesz w Historii.",
  },
  {
    q: "Czy są limity?",
    a: "Tak, godzinowy i dzienny. Zobaczysz, kiedy możesz pisać dalej.",
  },
  {
    q: "Czy muszę coś instalować?",
    a: "Nie. Amber działa w przeglądarce.",
  },
  {
    q: "Czy Amber zastępuje wizytę specjalisty?",
    a: "Nie. Amber powie, kiedy potrzebne jest obejrzenie obiektu.",
  },
];

export default function Landing() {
  return (
    <div className="landing">
      <div className="landing-bg" aria-hidden="true" />

      <header className="landing-nav">
        <span className="brand-logo landing-logo">{PRODUCT_NAME}</span>
        <Link href={LOGIN_PAGE_PATH} className="landing-link">
          Zaloguj się
        </Link>
      </header>

      <main>
        {/* 1. Góra strony */}
        <section className="landing-hero">
          <div className="hero-copy">
            <h1 className="hero-title">
              Zapytaj o swoje zabezpieczenia. <span className="hero-mark">Wiesz, co dalej.</span>
            </h1>
            <p className="hero-lead">
              Alarmy, CCTV i ochrona przeciwpożarowa. Odpowiedzi z oferty {PRODUCT_COMPANY} i jasny następny krok.
            </p>
            <div className="hero-actions">
              <Link href={SIGNUP_PATH} className="landing-cta">
                Zacznij za darmo
              </Link>
              <span className="hero-note">Londyn i okolice w obrębie M25</span>
            </div>
          </div>
          <TypingDemo question={EXAMPLE_QUESTION} answer={EXAMPLE_ANSWER} />
        </section>

        {/* 2. Problem i rezultat */}
        <section className="landing-section" aria-labelledby="problem-title">
          <h2 id="problem-title" className="section-title">Mniej szukania, więcej pewności</h2>
          <div className="compare">
            <Reveal className="compare-card compare-before" variant="up">
              <p className="compare-label">Dziś</p>
              <p>Nie wiesz, ile to kosztuje i czy potrzebna jest wizyta.</p>
            </Reveal>
            <Reveal className="compare-card compare-after" variant="up" delay={120}>
              <p className="compare-label">Z {PRODUCT_NAME}</p>
              <p>Pytasz zwykłymi słowami i wiesz, co dalej.</p>
            </Reveal>
          </div>
        </section>

        {/* 3. Co potrafi */}
        <section className="landing-section" aria-labelledby="features-title">
          <h2 id="features-title" className="section-title">Co potrafi {PRODUCT_NAME}</h2>
          <ol className="features">
            {FEATURES.map((f, i) => (
              <Reveal as="li" key={f.title} className="feature" variant="up" delay={i * 90}>
                <span className="feature-num" aria-hidden="true">
                  0{i + 1}
                </span>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </Reveal>
            ))}
          </ol>
        </section>

        {/* 4. Jak to działa */}
        <section className="landing-section" aria-labelledby="steps-title">
          <h2 id="steps-title" className="section-title">Jak to działa</h2>
          <ol className="steps">
            {STEPS.map((s, i) => (
              <Reveal as="li" key={s.title} className="step" variant="scale" delay={i * 120}>
                <span className="step-dot" aria-hidden="true">
                  {i + 1}
                </span>
                <div>
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                </div>
              </Reveal>
            ))}
          </ol>
        </section>

        {/* 5. Dla kogo */}
        <section className="landing-band" aria-labelledby="who-title">
          <div className="band-inner">
            <h2 id="who-title" className="section-title">Dla kogo</h2>
            <p className="band-lead">Domy i firmy w Londynie i okolicach.</p>
            <ul className="situations">
              {SITUATIONS.map((s, i) => (
                <Reveal as="li" key={s} className="situation" variant="up" delay={i * 100}>
                  {s}
                </Reveal>
              ))}
            </ul>
          </div>
        </section>

        {/* 6. Pytania i odpowiedzi */}
        <section className="landing-section landing-faq" aria-labelledby="faq-title">
          <h2 id="faq-title" className="section-title">Pytania i odpowiedzi</h2>
          <Reveal className="faq" variant="fade">
            {FAQ.map((item) => (
              <details key={item.q} className="faq-item">
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </Reveal>
        </section>

        {/* 7. Dół strony */}
        <section className="landing-final" aria-labelledby="final-title">
          <Reveal className="final-inner" variant="up">
            <h2 id="final-title">Zadaj pierwsze pytanie</h2>
            <p>Załóż konto i kliknij gotowy przykład.</p>
            <Link href={SIGNUP_PATH} className="landing-cta">
              Zacznij za darmo
            </Link>
          </Reveal>
        </section>
      </main>

      <footer className="landing-footer">
        <span className="brand-logo landing-logo footer-logo">{PRODUCT_NAME}</span>
        <span className="footer-text">Asystent {PRODUCT_COMPANY}</span>
        <Link href={LOGIN_PAGE_PATH}>Zaloguj się</Link>
      </footer>
    </div>
  );
}
