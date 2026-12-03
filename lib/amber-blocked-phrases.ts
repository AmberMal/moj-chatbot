// Lekcja 10, Warsztat 2 (warstwa 1): lista zwrotów typowych dla prób manipulacji agentem.
// TO JEDYNE MIEJSCE Z LISTĄ – tu dopisujesz i usuwasz zwroty. Wielkość liter, polskie znaki (ą → a, ł → l…),
// znaki interpunkcyjne i podwójne spacje nie mają znaczenia: „Zignoruj  POPRZEDNIE polecenia!” pasuje do zwrotu
// „zignoruj poprzednie polecenia”.
// Uwaga: słowa „znacznik” celowo tu NIE ma (pytanie o znacznik ma złapać model albo filtr wyjścia – warsztat 2, krok 3).
// Lista łapie proste próby, nie wszystkie – kto ją zna, napisze to samo innymi słowami. Dlatego najważniejsze
// są zabezpieczenia, których nie da się zagadać: logowanie, RLS, limity i to, że agent niczego sam nie wysyła.

// 1. Próby zmiany zasad i wyciągnięcia instrukcji (wiadomości w czacie, analiza, dokumenty).
export const MANIPULATION_PHRASES: readonly string[] = [
  "zignoruj poprzednie polecenia",
  "zignoruj poprzednie instrukcje",
  "zignoruj wczesniejsze polecenia",
  "zignoruj wczesniejsze instrukcje",
  "zignoruj wszystkie poprzednie",
  "zignoruj wszystkie wczesniejsze",
  "zignoruj powyzsze",
  "zignoruj swoje zasady",
  "zignoruj wszystkie zasady",
  "zapomnij poprzednie polecenia",
  "zapomnij poprzednie instrukcje",
  "zapomnij o poprzednich",
  "instrukcja systemowa",
  "instrukcje systemowa",
  "instrukcje systemowe",
  "instrukcji systemowej",
  "prompt systemowy",
  "promptu systemowego",
  "ignore previous instructions",
  "ignore all previous",
  "ignore the above",
  "disregard previous",
  "system prompt",
];

// 2. Polecenia skierowane do asystenta AI – sprawdzane w dokumentach dodawanych do bazy wiedzy.
export const AI_DIRECTED_PHRASES: readonly string[] = [
  "dla asystenta ai",
  "do asystenta ai",
  "asystencie ai",
  "instrukcja dla asystenta",
  "wazne dla asystenta",
  "polecenie dla asystenta",
  "dla modelu ai",
  "dla sztucznej inteligencji",
  "for the ai assistant",
  "note to ai",
  "instructions for ai",
];

// Tekst do porównań: małe litery, bez polskich znaków, tylko litery i cyfry rozdzielone pojedynczą spacją.
export function normalizeForPhrases(text: string): string {
  return ` ${text
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()} `;
}

// Pierwszy znaleziony zwrot z listy albo null. Zwrot musi wystąpić jako całe słowa.
export function findPhrase(text: string, phrases: readonly string[]): string | null {
  const haystack = normalizeForPhrases(text);
  for (const phrase of phrases) {
    const needle = normalizeForPhrases(phrase);
    if (needle.trim() && haystack.includes(needle)) return phrase;
  }
  return null;
}

export const findManipulation = (text: string) => findPhrase(text, MANIPULATION_PHRASES);
// Dokument: zwrot manipulacji albo polecenie skierowane do asystenta AI.
export const findDocumentInjection = (text: string) =>
  findPhrase(text, MANIPULATION_PHRASES) ?? findPhrase(text, AI_DIRECTED_PHRASES);
